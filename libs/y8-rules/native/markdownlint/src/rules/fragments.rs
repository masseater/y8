use std::cell::LazyCell;
use std::collections::HashMap;
use std::fmt::Write as _;
use std::sync::LazyLock;

use indexmap::IndexMap;
use memchr::{memchr, memmem};
use regex::Regex;
use y8_core::Kind;

use crate::facts::{CodeSpan, Facts, attribute, defined_destination, unescape, utf16_len};
use crate::patterns::cached_regex;
use crate::rule::{Options, Report, Rule, RuleMeta, rule};

rule!(Md051, "MD051", "Link fragments should be valid");

pub const RULES: &[&dyn Rule] = &[&Md051];

static ANCHOR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\{(#[a-z\d]+(?:[-_]+[a-z\d]+)*)\}").expect("anchor"));

static LINE_FRAGMENT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^#(?:L\d+(?:C\d+)?-L\d+(?:C\d+)?|L\d+)$").expect("line fragment")
});

static NOT_FRAGMENT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[^\p{L}\p{M}\p{N}\p{Pc}\- ]").expect("fragment"));

fn encode_uri_component(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            out.push(byte as char);
        } else {
            let _ = write!(out, "%{byte:02X}");
        }
    }
    out
}

fn heading_inline_text(facts: &Facts<'_>, id: u32, out: &mut String) {
    for (child, node) in facts.tree.children(id) {
        match node.kind {
            Kind::Text if facts.tree.parsed_text(child).is_some() => {}
            Kind::Text => out.push_str(&unescape(&facts.source.text[node.start..node.end])),
            Kind::Code => {
                let (start, end) = CodeSpan::read(&facts.source.text, node).content;
                out.push_str(&facts.source.text[start..end]);
            }
            Kind::Math { .. } => {
                out.push_str(facts.source.text[node.start..node.end].trim_matches('$'));
            }
            Kind::Image { .. } | Kind::InlineHtml => {}
            _ => heading_inline_text(facts, child, out),
        }
    }
}

fn heading_fragment(text: &str) -> String {
    let lower = text.to_lowercase();
    let kept = if lower.is_ascii() {
        lower.replace(
            |c: char| !c.is_ascii_alphanumeric() && !matches!(c, '_' | '-' | ' '),
            "",
        )
    } else {
        NOT_FRAGMENT.replace_all(&lower, "").into_owned()
    };
    format!("#{}", encode_uri_component(&kept.replace(' ', "-")))
}

fn known_fragments(facts: &Facts<'_>) -> IndexMap<String, usize> {
    let mut fragments = IndexMap::from([("#top".to_owned(), 0)]);
    for heading in facts.headings() {
        let mut text = String::new();
        heading_inline_text(facts, heading.id, &mut text);
        let fragment = heading_fragment(&text);
        if fragment == "#" {
            continue;
        }
        let count = fragments.get(&fragment).copied().unwrap_or(0);
        if count > 0 {
            fragments.insert(format!("{fragment}-{count}"), 0);
        }
        fragments.insert(fragment, count + 1);
        let node = facts.tree.node(heading.id);
        let line_end = facts.source.line_range(heading.last).1;
        let written = &facts.source.text[node.start..line_end.min(node.end.max(node.start))];
        if memmem::find(written.as_bytes(), b"{#").is_some() {
            for anchor in ANCHOR.captures_iter(written) {
                fragments.entry(anchor[1].to_owned()).or_insert(1);
            }
        }
    }
    for tag in facts.html_tags().iter().filter(|tag| !tag.close) {
        let id = attribute(tag.text, "id")
            .or_else(|| attribute(tag.text, "name").filter(|_| tag.name.eq_ignore_ascii_case("a")));
        if let Some(id) = id {
            fragments.insert(format!("#{id}"), 0);
        }
    }
    fragments
}

struct Target {
    start: usize,
    end: usize,
    raw: (usize, usize),
    text: String,
}

fn fragment_targets(facts: &Facts<'_>) -> Vec<Target> {
    let source = &facts.source.text;
    let target = |start: usize, end: usize, raw: &str| {
        let text = unescape(raw);
        (text.len() > 1 && text.starts_with('#')).then(|| {
            let at = raw.as_ptr() as usize - source.as_ptr() as usize;
            Target {
                start,
                end,
                raw: (at, at + raw.len()),
                text,
            }
        })
    };
    let links = facts.links().iter().filter_map(|link| {
        let (start, end) = (link.node.start, link.node.end);
        let is_image = matches!(link.node.kind, Kind::Image { .. });
        let is_tab = link.node.parent.is_some_and(|id| facts.is_docfx_tab(id));
        let written = link.resource.as_ref()?.destination;
        if is_image || is_tab {
            return None;
        }
        target(start, end, &source[written.0..written.1])
    });
    let definitions = facts.tree.definitions.iter().filter_map(|definition| {
        let raw = &source[definition.start..definition.end];
        memchr(b'#', raw.as_bytes())?;
        let end = definition.start + raw.trim_end().len();
        target(definition.start, end, defined_destination(raw)?)
    });
    let mut targets: Vec<Target> = links.chain(definitions).collect();
    targets.sort_by_key(|target| target.start);
    targets
}

impl Rule for Md051 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let targets = fragment_targets(facts);
        if targets.is_empty() {
            return;
        }
        let fragments = known_fragments(facts);
        let ignore_case = options.bool("ignore_case", false);
        let ignored_pattern = options
            .get("ignored_pattern")
            .and_then(serde_json::Value::as_str)
            .filter(|pattern| !pattern.is_empty());
        let ignored = ignored_pattern.and_then(cached_regex);
        let in_lower_case = LazyCell::new(|| {
            let mut known = HashMap::new();
            for fragment in fragments.keys() {
                known
                    .entry(fragment.to_lowercase())
                    .or_insert(fragment.as_str());
            }
            known
        });
        for target in targets {
            let Target {
                start,
                end,
                raw,
                text,
            } = target;
            let encoded = format!("#{}", encode_uri_component(&text[1..]));
            if fragments.contains_key(&encoded)
                || LINE_FRAGMENT.is_match(&encoded)
                || ignored.as_ref().is_some_and(|re| re.is_match(&text[1..]))
            {
                continue;
            }
            let line = facts.source.line_of(start);
            let single = facts.source.line_of(end.saturating_sub(1).max(start)) == line;
            let finding = match in_lower_case.get(&text.to_lowercase()) {
                Some(&key) if ignore_case || key == text => continue,
                Some(&key) => {
                    let finding = report
                        .add(line)
                        .detail(format!("Expected: {key}; Actual: {text}"));
                    if single {
                        finding.replace(raw.0, raw.1, key);
                    }
                    finding
                }
                None => report.add(line),
            };
            if single {
                let context = &facts.source.text[start..end];
                finding
                    .context(context)
                    .range(facts.column_of(start), utf16_len(context));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::apply_fixes::{defaults, found};

    #[test]
    fn the_fragment_of_a_heading_leaves_out_what_markdownlint_leaves_out() {
        for (heading, fragment) in [
            ("`` `x ``", "x"),
            ("` a`", "-a"),
            ("a ` b ` c", "a-b-c"),
            ("A &amp; B", "a--b"),
            ("A &#38; B", "a--b"),
            ("A \\&amp; B", "a-amp-b"),
            ("A &nothing; B", "a-nothing-b"),
            ("A \\_ B", "a-_-b"),
            ("A $b$ C", "a-b-c"),
        ] {
            let text = format!("# {heading}\n\n[a](#{fragment})\n\n[a](#{fragment}-)\n");
            let lines: Vec<Option<u32>> = found(&defaults(&["MD051"]), &text)[0]
                .iter()
                .map(|one| one.line)
                .collect();
            assert_eq!(lines, [Some(5)], "{text:?}");
        }
    }
}
