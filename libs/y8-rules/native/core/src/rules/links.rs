use std::borrow::Cow;
use std::cell::LazyCell;
use std::collections::HashMap;
use std::fmt::Write as _;
use std::sync::LazyLock;

use indexmap::IndexMap;
use memchr::{memchr, memmem};
use regex::Regex;

use super::common::{definition_lines, headings, inline_spans};
use super::headings::{is_docfx_tab, rule};
use super::inline::{attribute, html_tags, label_range};
use y8_core::utf16_len;
use y8_core::{
    Context, Kind, LineSet, LinkKind, ReferenceData, Report, Rule, RuleMeta, Tag, Usage,
    after_quotes, ellipsify,
};

rule!(
    Md052,
    ["MD052", "reference-links-images"],
    "Reference links and images should use a label that is defined",
    ["images", "links"]
);
rule!(
    Md053,
    ["MD053", "link-image-reference-definitions"],
    "Link and image reference definitions should be needed",
    ["images", "links"]
);

#[must_use]
pub fn normalize_label(text: &str) -> String {
    let lower = text.to_lowercase();
    let mut words = lower.split_whitespace();
    let mut label = words.next().unwrap_or_default().to_owned();
    for word in words {
        label.push(' ');
        label.push_str(word);
    }
    label
}

fn definition_label(text: &str) -> Option<(&str, &str)> {
    let inner = text.strip_prefix('[')?;
    let close = memchr(b']', inner.as_bytes())?;
    let end = close + usize::from(inner[close..].starts_with("]]:"));
    let (label, rest) = inner.split_at(end);
    let rest = rest.strip_prefix("]:")?;
    (!label.is_empty() && !label.ends_with('\\')).then_some((label, rest))
}

#[must_use]
pub fn reference_data<'c>(ctx: &Context<'c>) -> &'c ReferenceData {
    ctx.cache
        .references
        .get_or_init(|| compute_reference_data(ctx))
}

fn add_usage(data: &mut ReferenceData, shortcut: bool, label: &str, start: usize, end: usize) {
    let map = if shortcut {
        &mut data.shortcuts
    } else {
        &mut data.references
    };
    map.entry(normalize_label(label))
        .or_default()
        .push(Usage { start, end });
}

fn compute_reference_data(ctx: &Context<'_>) -> ReferenceData {
    let mut data = ReferenceData::default();
    collect_usages(ctx, &mut data);
    collect_undefined_footnotes(ctx, &mut data);
    collect_undefined(ctx, &mut data);
    collect_definitions(ctx, &mut data);
    data
}

fn collect_usages(ctx: &Context<'_>, data: &mut ReferenceData) {
    let mut add = |shortcut: bool, label: &str, start: usize, end: usize| {
        add_usage(data, shortcut, label, start, end);
    };
    let usages = ctx.tree.of([
        Tag::Link,
        Tag::Image,
        Tag::FootnoteReference,
        Tag::TaskListMarker,
    ]);
    for (_, node) in usages {
        match &node.kind {
            Kind::Link { link, label, .. } | Kind::Image { link, label, .. } => match link {
                LinkKind::Reference | LinkKind::Collapsed => {
                    add(false, label, node.start, node.end);
                }
                LinkKind::Shortcut => add(true, label, node.start, node.end),
                _ => {}
            },
            Kind::FootnoteReference { label } => {
                add(true, &format!("^{label}"), node.start, node.end);
            }
            Kind::TaskListMarker { checked: true } => add(
                true,
                ctx.source.text[node.start..node.end].trim_matches(['[', ']']),
                node.start,
                node.end,
            ),
            _ => {}
        }
    }
}

struct Bracket {
    cell: Option<u32>,
    end: usize,
}

fn brackets(ctx: &Context<'_>) -> Vec<Bracket> {
    let text = &ctx.source.text;
    let mut read_to = 0;
    let mut found = Vec::new();
    for (id, node) in ctx.tree.of(Tag::Text) {
        let is_escaped = node.start > read_to && text[..node.start].ends_with('\\');
        read_to = node.end;
        if matches!(&text[node.start..node.end], "[" | "![" | "]")
            && !is_escaped
            && !ctx.tree.inside(id, Tag::CodeBlock)
        {
            let cell = ctx
                .tree
                .ancestors(id)
                .find(|(_, node)| matches!(node.kind, Kind::TableCell));
            found.push(Bracket {
                cell: cell.map(|(cell, _)| cell),
                end: node.end,
            });
        }
    }
    found
}

fn holds(ctx: &Context<'_>, needle: &str) -> bool {
    memmem::find(ctx.source.text.as_bytes(), needle.as_bytes()).is_some()
}

fn collect_undefined_footnotes(ctx: &Context<'_>, data: &mut ReferenceData) {
    if !holds(ctx, "[^") {
        return;
    }
    for pair in brackets(ctx).windows(2) {
        let start = pair[0].end - 1;
        let end = pair[1].end;
        let label = ctx.source.text[start..end]
            .strip_prefix('[')
            .and_then(|text| text.strip_suffix(']'))
            .filter(|label| label.len() > 1 && label.starts_with('^'))
            .filter(|label| !label.contains(['[', ']']) && !label.contains(char::is_whitespace));
        if let Some(label) = label
            && pair[0].cell == pair[1].cell
        {
            add_usage(data, true, label, start, end);
            data.undefined_footnotes.insert(normalize_label(label));
        }
    }
}

fn collect_undefined(ctx: &Context<'_>, data: &mut ReferenceData) {
    let mut add = |shortcut: bool, label: &str, start: usize, end: usize| {
        add_usage(data, shortcut, label, start, end);
    };
    for reference in &ctx.tree.undefined_references {
        let (start, end) = (reference.start, reference.end);
        let span = &ctx.source.text[start..end];
        let open = start + usize::from(span.starts_with('!'));
        let Some(split) = trailing_label(span).map(|s| start + s) else {
            continue;
        };
        let first_end = if split > open { split } else { end };
        let first = valid_label_text(ctx, open + 1, first_end.saturating_sub(1));
        match reference.link {
            LinkKind::Shortcut | LinkKind::Collapsed => {
                if let Some(text) = first {
                    let is_shortcut = reference.link == LinkKind::Shortcut || split == open;
                    add(is_shortcut, &text, start, end);
                }
            }
            _ => {
                let second = valid_label_text(ctx, split + 1, end - 1);
                match (first, second) {
                    (Some(_), Some(text)) => add(false, &text, start, end),
                    (None, Some(text)) => add(true, &text, split, end),
                    _ => {}
                }
            }
        }
    }
}

fn collect_definitions(ctx: &Context<'_>, data: &mut ReferenceData) {
    if !holds(ctx, "]:") {
        return;
    }
    let mut known = LineSet::new(ctx.source);
    let mut definitions: Vec<(usize, String)> = Vec::new();
    let mut add = |start: usize, label: &str| {
        let line = ctx.source.line_of(start);
        known.add(line, line);
        definitions.push((line, normalize_label(label)));
    };
    for definition in &ctx.tree.definitions {
        add(definition.start, &definition.label);
    }
    for (_, node) in ctx.tree.of(Tag::FootnoteDefinition) {
        if let Kind::FootnoteDefinition { label } = &node.kind {
            add(node.start, &format!("^{label}"));
        }
    }
    let defined = definition_lines(ctx);
    let unread = ctx
        .source
        .body_lines()
        .filter(|&line| defined.has(line) && !known.has(line));
    definitions.extend(unread.filter_map(|line| {
        let (label, _) = definition_label(after_quotes(ctx.source.line(line)))?;
        Some((line, normalize_label(label)))
    }));
    definitions.sort_by_key(|&(line, _)| line);
    for (line, label) in definitions {
        if data.definitions.contains_key(&label) {
            data.duplicates.push((label, line));
        } else {
            data.definitions.insert(label, line);
        }
    }
}

impl Rule for Md052 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let shortcut_syntax = ctx.bool_option("shortcut_syntax", false);
        let ignored = ctx
            .strings_option("ignored_labels")
            .unwrap_or_else(|| vec!["x".to_owned()]);
        let data = reference_data(ctx);
        let shortcuts = data.shortcuts.iter().filter(|(label, _)| {
            shortcut_syntax || data.undefined_footnotes.contains(label.as_str())
        });
        for (label, usages) in data.references.iter().chain(shortcuts) {
            if data.definitions.contains_key(label) || ignored.contains(label) {
                continue;
            }
            for usage in usages {
                let line = ctx.source.line_of(usage.start);
                let line_end = ctx.source.line_range(line).1;
                let context = &ctx.source.text[usage.start..usage.end.min(line_end)];
                report
                    .add(line)
                    .detail(format!(
                        "Missing link or image reference definition: \"{label}\""
                    ))
                    .context(context)
                    .range(ctx.source.column_of(usage.start), utf16_len(context));
            }
        }
    }
}

impl Rule for Md053 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let ignored = ctx
            .strings_option("ignored_definitions")
            .unwrap_or_else(|| vec!["//".to_owned()]);
        let data = reference_data(ctx);
        let kept = LazyCell::new(|| {
            let mut kept = LineSet::new(ctx.source);
            for definition in &ctx.tree.definitions {
                let first = ctx.source.line_of(definition.start);
                let last = ctx.source.last_written(definition.start, definition.end);
                if ctx.source.line_of(last) > first {
                    kept.add(first, first);
                }
            }
            for (_, node) in ctx.tree.of(Tag::FootnoteDefinition) {
                let first = ctx.source.line_of(node.start);
                kept.add(first, first);
            }
            kept
        });
        let mut emit = |line: usize, detail: String| {
            let text = ctx.source.line(line);
            let finding = report
                .add(line)
                .detail(detail)
                .context(ellipsify(text, false, false))
                .range(1, utf16_len(text));
            let indent = text.bytes().take(3).take_while(|&byte| byte == b' ');
            let written = &text[indent.count()..];
            let rest = definition_label(written).map_or(written, |(_, rest)| rest);
            if !rest.trim().is_empty() && !kept.has(line) {
                finding.delete_line(ctx.source, line);
            }
        };
        for (label, &line) in &data.definitions {
            if ignored.contains(label)
                || data.references.contains_key(label)
                || data.shortcuts.contains_key(label)
            {
                continue;
            }
            emit(
                line,
                format!("Unused link or image reference definition: \"{label}\""),
            );
        }
        for (label, line) in &data.duplicates {
            if !ignored.contains(label) {
                emit(
                    *line,
                    format!("Duplicate link or image reference definition: \"{label}\""),
                );
            }
        }
    }
}

rule!(
    Md054,
    ["MD054", "link-image-style"],
    "Link and image style",
    ["images", "links"]
);
rule!(
    Md059,
    ["MD059", "descriptive-link-text"],
    "Link text should be descriptive",
    ["accessibility", "links"]
);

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

fn resource(text: &str) -> Option<(&str, bool)> {
    let inner = text.strip_suffix(')')?;
    let inner = inner.trim_start_matches([' ', '\t', '\n']);
    let (destination, rest) = if let Some(stripped) = inner.strip_prefix('<') {
        let close = stripped.find('>')?;
        (&stripped[..close], &stripped[close + 1..])
    } else {
        let mut depth = 0i32;
        let mut end = inner.len();
        let bytes = inner.as_bytes();
        let mut i = 0;
        while i < bytes.len() {
            match bytes[i] {
                b'\\' => i += 1,
                b'(' => depth += 1,
                b')' if depth > 0 => depth -= 1,
                b' ' | b'\t' | b'\n' => {
                    end = i;
                    break;
                }
                _ => {}
            }
            i += 1;
        }
        (&inner[..end], &inner[end..])
    };
    Some((destination, !rest.trim().is_empty()))
}

static BRACKET: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)(\\.)|([\[\]])").expect("bracket"));
static PARENTHESIS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)(\\.)|([()])").expect("parenthesis"));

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

fn defined_destination(definition: &str) -> Option<&str> {
    let colon = definition.find("]:")?;
    let rest = definition[colon + 2..].trim_start();
    Some(rest.strip_prefix('<').map_or_else(
        || rest.split_whitespace().next().unwrap_or(""),
        |inner| inner.split('>').next().unwrap_or(""),
    ))
}

fn written_destination(
    ctx: &Context<'_>,
    start: usize,
    end: usize,
    link: LinkKind,
    destination: &str,
    defined: &HashMap<&str, &str>,
) -> String {
    let text = &ctx.source.text;
    match link {
        LinkKind::Autolink | LinkKind::Email => text[start + 1..end - 1].to_owned(),
        LinkKind::Inline => label_range(ctx, start, end)
            .and_then(|(_, label_end)| {
                text[label_end + 1..end]
                    .strip_prefix('(')
                    .and_then(resource)
            })
            .map_or_else(|| destination.to_owned(), |(raw, _)| raw.to_owned()),
        _ => (*defined.get(destination).unwrap_or(&destination)).to_owned(),
    }
}

impl Rule for Md054 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let autolink = ctx.bool_option("autolink", true);
        let inline = ctx.bool_option("inline", true);
        let full = ctx.bool_option("full", true);
        let collapsed = ctx.bool_option("collapsed", true);
        let shortcut = ctx.bool_option("shortcut", true);
        let url_inline = ctx.bool_option("url_inline", true);
        if autolink && inline && full && collapsed && shortcut && url_inline {
            return;
        }
        let defined: HashMap<&str, &str> = ctx
            .tree
            .definitions
            .iter()
            .rev()
            .filter_map(|definition| {
                let written = &ctx.source.text[definition.start..definition.end];
                Some((&*definition.destination, defined_destination(written)?))
            })
            .collect();
        for (_, node) in ctx.tree.of([Tag::Link, Tag::Image]) {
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
            let error = match link {
                LinkKind::Autolink | LinkKind::Email => !autolink && !destination.is_empty(),
                LinkKind::Inline => {
                    let Some((label_start, label_end)) = label_range(ctx, node.start, node.end)
                    else {
                        continue;
                    };
                    let label = &ctx.source.text[label_start..label_end];
                    let Some((raw, titled)) = ctx.source.text[label_end + 1..node.end]
                        .strip_prefix('(')
                        .and_then(resource)
                    else {
                        continue;
                    };
                    !raw.is_empty()
                        && (!inline
                            || (!url_inline
                                && autolink
                                && !image
                                && !titled
                                && label == raw
                                && autolink_able(raw)))
                }
                LinkKind::Reference => !destination.is_empty() && !full,
                LinkKind::Collapsed => !destination.is_empty() && !collapsed,
                LinkKind::Shortcut => !destination.is_empty() && !shortcut,
                LinkKind::Wiki => false,
            };
            if !error {
                continue;
            }
            let text = &ctx.source.text[node.start..node.end];
            let first_line = text.split(['\n', '\r']).next().unwrap_or("");
            let written =
                written_destination(ctx, node.start, node.end, *link, destination, &defined);
            let can_autolink = autolink && !image && autolink_able(&written);
            let rewritten = if inline && (url_inline || !can_autolink) {
                let label = match label_range(ctx, node.start, node.end) {
                    Some((start, end)) if !matches!(link, LinkKind::Autolink | LinkKind::Email) => {
                        &ctx.source.text[start..end]
                    }
                    _ => written.as_str(),
                };
                (!label.is_empty()).then(|| {
                    format!(
                        "{}[{}]({})",
                        if image { "!" } else { "" },
                        escaped(&BRACKET, label),
                        escaped(&PARENTHESIS, &written)
                    )
                })
            } else {
                can_autolink.then(|| format!("<{}>", unescape(&written)))
            };
            let finding = report.context(ctx.source.line_of(node.start), first_line, false, false);
            if first_line.len() == text.len() {
                finding.range(ctx.source.column_of(node.start), utf16_len(text));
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
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let prohibited: Vec<String> = ctx
            .strings_option("prohibited_texts")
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
        for (id, node) in ctx.tree.of(Tag::Link) {
            let Kind::Link { link, .. } = &node.kind else {
                continue;
            };
            if inline_spans(ctx).math.hold(node.start) {
                continue;
            }
            if matches!(link, LinkKind::Autolink | LinkKind::Email | LinkKind::Wiki) {
                continue;
            }
            if ctx
                .tree
                .children(id)
                .any(|(_, child)| matches!(child.kind, Kind::Code | Kind::InlineHtml))
            {
                continue;
            }
            let Some((start, end)) = label_range(ctx, node.start, node.end) else {
                continue;
            };
            let text = &ctx.source.text[start..end];
            if !prohibited.contains(&normalize_text(text)) {
                continue;
            }
            let finding = report.context(
                ctx.source.line_of(start),
                &ctx.source.text[start - 1..=end].replace('\n', " "),
                false,
                false,
            );
            if !text.contains('\n') {
                finding.range(ctx.source.column_of(start), utf16_len(text));
            }
        }
    }
}

rule!(
    Md051,
    ["MD051", "link-fragments"],
    "Link fragments should be valid",
    ["links"]
);

static ANCHOR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\{(#[a-z\d]+(?:[-_]+[a-z\d]+)*)\}").expect("anchor"));
static LINE_FRAGMENT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^#(?:L\d+(?:C\d+)?-L\d+(?:C\d+)?|L\d+)$").expect("line fragment")
});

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

fn heading_inline_text(ctx: &Context<'_>, id: u32, out: &mut String) {
    for (child, node) in ctx.tree.children(id) {
        match node.kind {
            Kind::Text => out.push_str(&unescape(&ctx.source.text[node.start..node.end])),
            Kind::Code | Kind::Math { .. } => {
                let raw = &ctx.source.text[node.start..node.end];
                let marker = raw.chars().next().unwrap_or('`');
                let ticks = raw.len() - raw.trim_start_matches(marker).len();
                let inner = &raw[ticks..raw.len().saturating_sub(ticks).max(ticks)];
                out.push_str(inner);
            }
            Kind::Image { .. } | Kind::InlineHtml => {}
            _ => heading_inline_text(ctx, child, out),
        }
    }
}

fn unescape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = memchr(b'\\', rest.as_bytes()) {
        out.push_str(&rest[..at]);
        rest = &rest[at + 1..];
        let escaped = rest.chars().next().filter(char::is_ascii_punctuation);
        out.push(escaped.unwrap_or('\\'));
        rest = &rest[escaped.map_or(0, char::len_utf8)..];
    }
    out.push_str(rest);
    out
}

static NOT_FRAGMENT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[^\p{L}\p{M}\p{N}\p{Pc}\- ]").expect("fragment"));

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

fn known_fragments(ctx: &Context<'_>) -> IndexMap<String, usize> {
    let mut fragments = IndexMap::from([("#top".to_owned(), 0)]);
    for heading in headings(ctx) {
        let mut text = String::new();
        heading_inline_text(ctx, heading.id, &mut text);
        let fragment = heading_fragment(&text);
        if fragment == "#" {
            continue;
        }
        let count = fragments.get(&fragment).copied().unwrap_or(0);
        if count > 0 {
            fragments.insert(format!("{fragment}-{count}"), 0);
        }
        fragments.insert(fragment, count + 1);
        let node = ctx.tree.node(heading.id);
        let line_end = ctx.source.line_range(heading.last).1;
        let written = &ctx.source.text[node.start..line_end.min(node.end.max(node.start))];
        if memmem::find(written.as_bytes(), b"{#").is_some() {
            for anchor in ANCHOR.captures_iter(written) {
                fragments.entry(anchor[1].to_owned()).or_insert(1);
            }
        }
    }
    for tag in html_tags(ctx).iter().filter(|tag| !tag.close) {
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

fn fragment_targets(ctx: &Context<'_>) -> Vec<Target> {
    let source = &ctx.source.text;
    let holds_fragment = |start: usize, end: usize| {
        let written = &source.as_bytes()[start..end];
        memchr(b'#', written).is_some()
    };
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
    let links = ctx.tree.of(Tag::Link).filter_map(|(_, node)| {
        let is_inline = matches!(
            node.kind,
            Kind::Link {
                link: LinkKind::Inline,
                ..
            }
        );
        if !is_inline
            || !holds_fragment(node.start, node.end)
            || inline_spans(ctx).math.hold(node.start)
            || node.parent.is_some_and(|id| is_docfx_tab(ctx.tree, id))
        {
            return None;
        }
        let (_, label_end) = label_range(ctx, node.start, node.end)?;
        let written = source[label_end + 1..node.end].strip_prefix('(')?;
        target(node.start, node.end, resource(written)?.0)
    });
    let definitions = ctx.tree.definitions.iter().filter_map(|definition| {
        if !holds_fragment(definition.start, definition.end) {
            return None;
        }
        let raw = &source[definition.start..definition.end];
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
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let targets = fragment_targets(ctx);
        if targets.is_empty() {
            return;
        }
        let fragments = known_fragments(ctx);
        let ignore_case = ctx.bool_option("ignore_case", false);
        let ignored_pattern = ctx
            .option("ignored_pattern")
            .and_then(serde_json::Value::as_str)
            .filter(|pattern| !pattern.is_empty());
        let ignored = ignored_pattern.and_then(super::common::cached_regex);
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
            let line = ctx.source.line_of(start);
            let single = ctx.source.line_of(end.saturating_sub(1).max(start)) == line;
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
                let context = &ctx.source.text[start..end];
                finding
                    .context(context)
                    .range(ctx.source.column_of(start), utf16_len(context));
            }
        }
    }
}

fn trailing_label(span: &str) -> Option<usize> {
    if !span.ends_with(']') {
        return None;
    }
    let bytes = span.as_bytes();
    let mut depth = 0i32;
    let mut index = bytes.len();
    while index > 0 {
        index -= 1;
        let escaped = index > 0 && bytes[index - 1] == b'\\';
        match bytes[index] {
            b']' if !escaped => depth += 1,
            b'[' if !escaped => {
                depth -= 1;
                if depth == 0 {
                    return Some(index);
                }
            }
            _ => {}
        }
    }
    None
}

static ENTITY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"&(?:#\d+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);").expect("entity")
});

fn valid_label_text(ctx: &Context<'_>, start: usize, end: usize) -> Option<String> {
    let source = ctx.source.text.as_str();
    let mut pieces: Vec<(usize, usize, Cow<'_, str>)> = Vec::new();
    let mut verbatim_until = 0;
    for (_, node) in ctx.tree.between(start, end) {
        if node.start < verbatim_until {
            continue;
        }
        let written = &source[node.start..node.end];
        let piece = match &node.kind {
            Kind::SoftBreak | Kind::HardBreak => Cow::Borrowed("\n"),
            Kind::Code
            | Kind::InlineHtml
            | Kind::Math { .. }
            | Kind::Link {
                link: LinkKind::Autolink | LinkKind::Email,
                ..
            } => {
                verbatim_until = node.end;
                Cow::Borrowed(written)
            }
            Kind::Text => {
                let mut kept = written.chars();
                if source[..node.start].ends_with('\\') {
                    kept.next();
                }
                let kept = kept.as_str();
                if memchr(b'&', kept.as_bytes()).is_some() {
                    ENTITY.replace_all(kept, "")
                } else {
                    Cow::Borrowed(kept)
                }
            }
            _ => continue,
        };
        pieces.push((node.start, node.end, piece));
    }
    pieces.sort_by_key(|piece| piece.0);
    let markers =
        |from: usize, to: usize| source[from..to].chars().filter(|c| matches!(c, '*' | '_'));
    let mut text = String::new();
    let mut at = start;
    for (piece_start, piece_end, piece) in pieces {
        text.extend(markers(at, piece_start));
        text.push_str(&piece);
        at = at.max(piece_end);
    }
    text.extend(markers(at, end));
    let text = text.trim();
    (!text.is_empty() && !text.contains(']')).then(|| text.to_owned())
}
