use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::LazyLock;

use memchr::{memchr, memmem};
use regex::Regex;
use y8_core::{Kind, LinkKind, Tag};

use crate::facts::{Facts, LineCursor, Link, Resource, defined_destination, unescape, utf16_len};
use crate::rule::{Options, Report, Rule, RuleMeta, rule};

rule!(Md011, "MD011", "Reversed link syntax");

rule!(Md039, "MD039", "Spaces inside link text");

rule!(Md042, "MD042", "No empty links");

rule!(Md054, "MD054", "Link and image style");

rule!(Md059, "MD059", "Link text should be descriptive");

pub const RULES: &[&dyn Rule] = &[&Md011, &Md039, &Md042, &Md054, &Md059];

fn reversed_link(line: &str, from: usize, (close, end): (usize, usize)) -> Option<usize> {
    let open = line[..close].rfind(['(', ')'])?;
    let is_open = match line[..open].chars().next_back() {
        None => from == 0,
        Some(before) => before != '\\' && open - before.len_utf8() >= from,
    };
    let label = &line[close + 2..end];
    (is_open
        && line[open..].starts_with('(')
        && open + 1 < close
        && !label.is_empty()
        && !label.starts_with('^'))
    .then_some(open)
}

impl Rule for Md011 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        let clean = facts.sanitized();
        let mut cursor = LineCursor::new(facts.source);
        let mut from = facts.source.body_start;
        let mut next = from;
        let mut bracket = from;
        while let Some(found) = memmem::find(&clean.as_bytes()[next..], b")[") {
            let close = next + found;
            next = close + 2;
            let index = cursor.line_of(close);
            if facts.ignored_lines().has(index) {
                continue;
            }
            let line = facts.masked_line(index);
            let (line_start, line_end) = facts.source.line_range(index);
            if bracket < next {
                bracket = memchr(b']', &clean.as_bytes()[next..])
                    .map_or(clean.len(), |ahead| next + ahead);
            }
            if bracket >= line_end {
                continue;
            }
            let written_from = from.saturating_sub(line_start);
            let (closing, end) = (close - line_start, bracket - line_start + 1);
            let Some(open) = reversed_link(line, written_from, (closing, end - 1)) else {
                continue;
            };
            from = line_start + end;
            next = from;
            if line[end..].starts_with('(')
                || line[..closing].ends_with('\\')
                || line[..end - 1].ends_with('\\')
                || facts.verbatim().overlap(line_start + open, from)
            {
                continue;
            }
            let text = &line[open..end];
            let written = facts.source.line(index);
            let link = format!(
                "[{}]({})",
                &written[open + 1..closing],
                &written[closing + 2..end - 1]
            );
            report
                .add(index)
                .detail(text)
                .range(facts.column_of(line_start + open), utf16_len(text))
                .replace(line_start + open, from, link);
        }
    }
}

fn collapse_ws(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut in_ws = false;
    for c in text.chars() {
        if c.is_whitespace() {
            if !in_ws {
                out.push(' ');
            }
            in_ws = true;
        } else {
            out.push(c);
            in_ws = false;
        }
    }
    out
}

fn text_links<'f, 'doc>(facts: &'f Facts<'doc>) -> impl Iterator<Item = &'f Link<'doc>> {
    facts
        .links()
        .iter()
        .filter(|link| matches!(link.node.kind, Kind::Link { .. }))
}

impl Rule for Md039 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for link in text_links(facts) {
            let (start, end) = link.label;
            let text = &facts.source.text[start..end];
            if text.trim().len() == text.len() {
                continue;
            }
            let label_context = collapse_ws(&facts.source.text[start - 1..=end]);
            if text.trim_start().len() != text.len() {
                let lead = text.len() - text.trim_start_matches([' ', '\t']).len();
                if lead > 0 {
                    report
                        .context(facts.source.line_of(start), &label_context, true, false)
                        .range(facts.column_of(start), lead)
                        .replace(start, start + lead, "");
                } else {
                    report.context(facts.source.line_of(start) + 1, &label_context, true, false);
                }
            }
            if text.trim_end().len() != text.len() {
                let trail = text.len() - text.trim_end_matches([' ', '\t']).len();
                if trail > 0 {
                    report
                        .context(facts.source.line_of(end), &label_context, false, true)
                        .range(facts.column_of(end) - trail, trail)
                        .replace(end - trail, end, "");
                } else {
                    report.context(
                        facts.source.line_of(end).saturating_sub(1),
                        &label_context,
                        false,
                        true,
                    );
                }
            }
        }
    }
}

impl Rule for Md042 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for link in text_links(facts) {
            let node = link.node;
            let empty = match (&link.resource, &node.kind) {
                (Some(Resource { destination, .. }), _) => {
                    let written = facts.source.text[destination.0..destination.1].trim();
                    written.is_empty() || written == "#"
                }
                (None, Kind::Link { destination, .. }) => destination == "#",
                _ => false,
            };
            if empty {
                let text = &facts.source.text[node.start..node.end];
                report
                    .context(facts.source.line_of(node.start), text, false, false)
                    .range(facts.column_of(node.start), utf16_len(text));
            }
        }
    }
}

static BRACKET: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)(\\.)|([\[\]])").expect("bracket"));

static PARENTHESIS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)(\\.)|([()])").expect("parenthesis"));

fn autolink_able(destination: &str) -> bool {
    static SCHEME: LazyLock<Regex> =
        LazyLock::new(|| Regex::new("^([A-Za-z][A-Za-z0-9+.-]*):(.*)$").expect("scheme"));
    let Some(caps) = SCHEME.captures(destination) else {
        return false;
    };
    let special =
        ["http", "https", "ws", "wss", "ftp", "file"].contains(&caps[1].to_lowercase().as_str());
    if special
        && caps[1].to_lowercase() != "file"
        && caps[2].trim_start_matches(['/', '\\']).is_empty()
    {
        return false;
    }
    !destination.contains([' ', '<', '>'])
}

fn escaped(pattern: &Regex, text: &str) -> String {
    pattern
        .replace_all(text, |found: &regex::Captures<'_>| {
            found.get(1).map_or_else(
                || format!("\\{}", &found[2]),
                |pair| pair.as_str().to_owned(),
            )
        })
        .into_owned()
}

fn defined_destinations<'doc>(facts: &Facts<'doc>) -> HashMap<&'doc str, &'doc str> {
    let in_order = facts.tree.definitions.iter();
    in_order
        .rev()
        .filter_map(|definition| {
            let written = &facts.source.text[definition.start..definition.end];
            Some((&*definition.destination, defined_destination(written)?))
        })
        .collect()
}

impl Rule for Md054 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let autolink = options.bool("autolink", true);
        let inline = options.bool("inline", true);
        let full = options.bool("full", true);
        let collapsed = options.bool("collapsed", true);
        let shortcut = options.bool("shortcut", true);
        let url_inline = options.bool("url_inline", true);
        if autolink && inline && full && collapsed && shortcut && url_inline {
            return;
        }
        let defined = defined_destinations(facts);
        for (id, node) in facts.tree.of([Tag::Link, Tag::Image]) {
            if facts.math().hold(node.start) {
                continue;
            }
            let (link, destination, title, image) = match &node.kind {
                Kind::Link {
                    link,
                    destination,
                    title,
                    ..
                } => (link, destination, title, false),
                Kind::Image {
                    link,
                    destination,
                    title,
                    ..
                } => (link, destination, title, true),
                _ => continue,
            };
            let text = &facts.source.text;
            let read = facts.link(id);
            let resource = read.and_then(|read| read.resource.as_ref());
            let label = read.map(|read| &text[read.label.0..read.label.1]);
            let inside = resource.map(|resource| {
                let (start, end) = resource.destination;
                &text[start..end]
            });
            let error = match link {
                LinkKind::Autolink | LinkKind::Email => !autolink && !destination.is_empty(),
                LinkKind::Inline => {
                    let (Some(raw), Some(resource)) = (inside, resource) else {
                        continue;
                    };
                    !raw.is_empty()
                        && (!inline
                            || (!url_inline
                                && autolink
                                && !image
                                && !resource.has_title
                                && label == Some(raw)
                                && autolink_able(raw)))
                }
                LinkKind::Reference => !destination.is_empty() && !full,
                LinkKind::Collapsed => !destination.is_empty() && !collapsed,
                LinkKind::Shortcut => !destination.is_empty() && !shortcut,
            };
            if !error {
                continue;
            }
            let whole = &text[node.start..node.end];
            let first_line = whole.split(['\n', '\r']).next().unwrap_or("");
            let written = match link {
                LinkKind::Autolink | LinkKind::Email => &whole[1..whole.len() - 1],
                LinkKind::Inline => inside.unwrap_or(destination),
                _ => defined.get(&**destination).unwrap_or(&&**destination),
            };
            let can_autolink = autolink && !image && autolink_able(written);
            let rewritten = if inline && (url_inline || !can_autolink) {
                let label = label.map_or_else(|| escaped(&BRACKET, written).into(), Cow::Borrowed);
                (!label.is_empty()).then(|| {
                    format!(
                        "{}[{label}]({})",
                        if image { "!" } else { "" },
                        escaped(&PARENTHESIS, written)
                    )
                })
            } else {
                can_autolink.then(|| format!("<{}>", unescape(written)))
            };
            let finding =
                report.context(facts.source.line_of(node.start), first_line, false, false);
            if first_line.len() == whole.len() {
                finding.range(facts.column_of(node.start), utf16_len(whole));
                if let Some(link) = rewritten
                    && title.is_empty()
                    && !written.contains(char::is_whitespace)
                {
                    finding.replace(node.start, node.end, link);
                }
            }
        }
    }
}

fn normalize_text(text: &str) -> String {
    text.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

impl Rule for Md059 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let prohibited: Vec<String> = options
            .strings("prohibited_texts")
            .unwrap_or_else(|| {
                ["click here", "here", "link", "more"]
                    .map(str::to_owned)
                    .to_vec()
            })
            .iter()
            .map(|t| normalize_text(t))
            .collect();
        if prohibited.is_empty() {
            return;
        }
        for link in text_links(facts) {
            if facts
                .tree
                .children(link.id)
                .any(|(_, child)| matches!(child.kind, Kind::Code | Kind::InlineHtml))
            {
                continue;
            }
            let (start, end) = link.label;
            let text = &facts.source.text[start..end];
            if !prohibited.contains(&normalize_text(text)) {
                continue;
            }
            let finding = report.context(
                facts.source.line_of(start),
                &facts.source.text[start - 1..=end].replace('\n', " "),
                false,
                false,
            );
            if !text.contains('\n') {
                finding.range(facts.column_of(start), utf16_len(text));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use crate::apply_fixes::{calls, fixed, found};

    fn places(name: &str, options: &Value, text: &str) -> Vec<(Option<u32>, Option<u32>)> {
        let found = found(&calls(&[(name, options.clone())]), text);
        let places = found[0].iter().map(|one| (one.column, one.length));
        places.collect()
    }

    #[test]
    fn the_label_ends_after_what_stands_in_it() {
        let inside = [
            "<b c=\"]\">",
            "<a title=\"]\">x</a>",
            "<http://a.b/]> x",
            "`]`",
            "\\]",
            "![](y])",
            "[x]",
            "",
        ];
        let only_references = json!({ "inline": false, "url_inline": false });
        for inside in inside {
            for (name, options, text) in [
                ("MD051", &json!({}), format!("[a {inside}](#nope)")),
                ("MD054", &only_references, format!("[a {inside}](x)")),
                ("MD042", &json!({}), format!("[a {inside}]()")),
            ] {
                let whole = (Some(1), Some(text.len() as u32));
                let first = places(name, options, &text).first().copied();
                assert_eq!(first, Some(whole), "{name} {text:?}");
            }
            let text = format!("[a{inside} ](x)");
            let space = (Some(inside.len() as u32 + 3), Some(1));
            assert_eq!(places("MD039", &json!({}), &text), [space], "{text:?}");
        }
    }

    #[test]
    fn a_link_made_inline_holds_what_stood_in_it() {
        let options = json!({ "full": false });
        for inside in ["![a](b)", "![][b]", "`[a]`", "a \\[b\\]"] {
            let definition = "\n\n[c]: d\n[b]: <>\n";
            assert_eq!(
                fixed(
                    &calls(&[("MD054", options.clone())]),
                    &format!("[{inside}][c]{definition}")
                ),
                Some(format!("[{inside}](d){definition}")),
            );
        }
    }

    #[test]
    fn a_link_is_empty_by_its_destination_alone() {
        for (text, count) in [
            ("[a](# \"x](y\")\n", 1),
            ("[a](# \"x\")\n", 1),
            ("[a](<>)\n", 1),
            ("[a](<#\\>>)\n", 0),
            ("[a](b \"](#\")\n", 0),
        ] {
            assert_eq!(places("MD042", &json!({}), text).len(), count, "{text:?}");
        }
    }

    #[test]
    fn an_escaped_bracket_does_not_end_a_destination() {
        let options = json!({ "ignored_pattern": "^x>y$" });
        for text in ["[a](<#x\\>y>)\n", "[a]: <#x\\>y>\n"] {
            assert_eq!(places("MD051", &options, text), [], "{text:?}");
        }
    }
}
