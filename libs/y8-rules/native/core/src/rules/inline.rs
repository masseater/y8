use std::borrow::Cow;
use std::cell::LazyCell;
use std::collections::HashMap;

use memchr::{memchr, memchr2, memmem};

use super::autolink::{holds_autolink, literal_autolinks};
use super::common::{inline_spans, is_comment_html};
use super::headings::rule;
use y8_core::utf16_len;
use y8_core::{Context, HtmlTag, Kind, Kinds, LinkKind, Report, Rule, RuleMeta, Spans, Tag, Tree};

rule!(Md033, ["MD033", "no-inline-html"], "Inline HTML", ["html"]);
rule!(
    Md034,
    ["MD034", "no-bare-urls"],
    "Bare URL used",
    ["links", "url"]
);
rule!(
    Md035,
    ["MD035", "hr-style"],
    "Horizontal rule style",
    ["hr"]
);
rule!(
    Md036,
    ["MD036", "no-emphasis-as-heading"],
    "Emphasis used instead of a heading",
    ["headings", "emphasis"]
);
rule!(
    Md037,
    ["MD037", "no-space-in-emphasis"],
    "Spaces inside emphasis markers",
    ["whitespace", "emphasis"]
);
rule!(
    Md038,
    ["MD038", "no-space-in-code"],
    "Spaces inside code span elements",
    ["whitespace", "code"]
);
rule!(
    Md039,
    ["MD039", "no-space-in-links"],
    "Spaces inside link text",
    ["whitespace", "links"]
);
rule!(
    Md042,
    ["MD042", "no-empty-links"],
    "No empty links",
    ["links"]
);
rule!(
    Md045,
    ["MD045", "no-alt-text"],
    "Images should have alternate text (alt text)",
    ["accessibility", "images"]
);
rule!(
    Md049,
    ["MD049", "emphasis-style"],
    "Emphasis style",
    ["emphasis"]
);
rule!(
    Md050,
    ["MD050", "strong-style"],
    "Strong style",
    ["emphasis"]
);

fn after_name(
    text: &str,
    opens: impl Fn(char) -> bool,
    goes_on: impl Fn(char) -> bool,
) -> Option<&str> {
    text.starts_with(opens)
        .then(|| text[1..].trim_start_matches(goes_on))
}

fn after_value(text: &str) -> Option<&str> {
    let quote = text.chars().next()?;
    if matches!(quote, '"' | '\'') {
        return text[1..].split_once(quote).map(|(_, rest)| rest);
    }
    let rest = text.trim_start_matches(|c: char| {
        !c.is_whitespace() && !matches!(c, '"' | '\'' | '=' | '<' | '>' | '`' | '/')
    });
    (rest.len() < text.len()).then_some(rest)
}

fn tag_length(text: &str) -> Option<usize> {
    let inner = text.strip_prefix('<')?;
    let closing = inner.starts_with('/');
    let name = inner.strip_prefix('/').unwrap_or(inner);
    let mut rest = after_name(
        name,
        |c| c.is_ascii_alphabetic(),
        |c| c.is_ascii_alphanumeric() || c == '-',
    )?;
    loop {
        let next = rest.trim_start();
        let closed = next
            .strip_prefix('>')
            .or_else(|| next.strip_prefix("/>").filter(|_| !closing));
        if let Some(after) = closed {
            return Some(text.len() - after.len());
        }
        if closing || next.len() == rest.len() {
            return None;
        }
        rest = after_name(
            next,
            |c| c.is_ascii_alphabetic() || matches!(c, '_' | ':'),
            |c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | ':' | '-'),
        )?;
        if let Some(value) = rest.trim_start().strip_prefix('=') {
            rest = after_value(value.trim_start())?;
        }
    }
}

fn written_tags(text: &str) -> impl Iterator<Item = (usize, usize)> {
    let mut at = 0;
    std::iter::from_fn(move || {
        loop {
            let start = at + memchr(b'<', &text.as_bytes()[at..])?;
            at = start + 1;
            if let Some(length) = tag_length(&text[start..]) {
                at = start + length;
                return Some((start, at));
            }
        }
    })
}

fn comments(text: &str) -> impl Iterator<Item = (usize, usize)> {
    let mut at = 0;
    std::iter::from_fn(move || {
        let start = at + memmem::find(&text.as_bytes()[at..], b"<!--")?;
        let content = start + "<!--".len();
        at = content + memmem::find(&text.as_bytes()[content..], b"-->")? + "-->".len();
        Some((start, at))
    })
}

#[must_use]
pub fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let ends_value = |c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '>');
    tag.char_indices()
        .filter(|(_, c)| c.is_whitespace())
        .find_map(|(at, space)| {
            let (written, rest) = tag[at + space.len_utf8()..].split_at_checked(name.len())?;
            if !written.eq_ignore_ascii_case(name) {
                return None;
            }
            let value = rest.trim_start().strip_prefix('=')?.trim_start();
            let value = value.strip_prefix(['"', '\'']).unwrap_or(value);
            value.split(ends_value).next()
        })
}

fn tag(start: usize, text: &str, in_table: bool) -> Option<HtmlTag<'_>> {
    let inner = text.strip_prefix('<')?;
    let first = inner.chars().next().filter(|c| !matches!(c, '!' | '>'))?;
    let rest = &inner[first.len_utf8()..];
    let after = rest.trim_start_matches(|c: char| !c.is_whitespace() && !matches!(c, '/' | '>'));
    let raw = &inner[..inner.len() - after.len()];
    let name = raw.strip_prefix('/').unwrap_or(raw);
    Some(HtmlTag {
        start,
        text,
        name,
        close: name.len() < raw.len(),
        in_table,
    })
}

#[must_use]
pub fn html_tags<'c>(ctx: &Context<'c>) -> &'c [HtmlTag<'c>] {
    ctx.cache.html_tags.get_or_init(|| compute_html_tags(ctx))
}

fn compute_html_tags<'a>(ctx: &Context<'a>) -> Vec<HtmlTag<'a>> {
    let source = ctx.source;
    let mut tags = Vec::new();
    for (id, node) in ctx.tree.of([Tag::InlineHtml, Tag::HtmlBlock]) {
        let text = &source.text[node.start..node.end];
        if matches!(node.kind, Kind::InlineHtml) {
            if tag_length(text) == Some(text.len()) {
                tags.extend(tag(node.start, text, ctx.tree.inside(id, Tag::Table)));
            }
        } else if !is_comment_html(text) {
            let hidden = Spans::new(code_span_ranges(text).chain(comments(text)).collect());
            tags.extend(
                written_tags(text)
                    .filter(|&(start, _)| !hidden.hold(start))
                    .filter_map(|(start, end)| tag(node.start + start, &text[start..end], false)),
            );
        }
    }
    tags.sort_by_key(|tag| tag.start);
    tags
}

fn backticks(bytes: &[u8], from: usize, length: usize) -> Option<(usize, usize)> {
    let mut at = from;
    loop {
        let start = at + memchr(b'`', bytes.get(at..)?)?;
        let run = bytes[start..].iter();
        at = start + run.take_while(|&&byte| byte == b'`').count();
        if at - start >= length {
            return Some((start, at));
        }
    }
}

fn code_span_ranges(text: &str) -> impl Iterator<Item = (usize, usize)> {
    let bytes = text.as_bytes();
    let mut at = 0;
    std::iter::from_fn(move || {
        loop {
            let (start, opened) = backticks(bytes, at, 1)?;
            let length = opened - start;
            at = opened;
            if let Some((close, end)) = backticks(bytes, opened, length)
                && end - close == length
            {
                at = end;
                return Some((start, end));
            }
        }
    })
}

fn first_line_len(text: &str) -> usize {
    utf16_len(text.split(['\n', '\r']).next().unwrap_or(""))
}

impl Rule for Md033 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let lower = |key: &str| -> Option<Vec<String>> {
            ctx.option(key)
                .and_then(serde_json::Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .map(|v| v.as_str().map_or_else(|| v.to_string(), str::to_lowercase))
                        .collect()
                })
        };
        let allowed = lower("allowed_elements").unwrap_or_default();
        let table_allowed = lower("table_allowed_elements").unwrap_or_else(|| allowed.clone());
        for tag in html_tags(ctx).iter().filter(|t| !t.close) {
            let name = tag.name.to_lowercase();
            if (tag.in_table || !allowed.contains(&name))
                && (!tag.in_table || !table_allowed.contains(&name))
            {
                let line = ctx.source.line_of(tag.start);
                report
                    .add(line)
                    .detail(format!("Element: {}", tag.name))
                    .range(ctx.source.column_of(tag.start), first_line_len(tag.text));
            }
        }
    }
}

const LEAVES: Kinds = Kinds::of([Tag::Paragraph, Tag::Heading, Tag::TableCell]);

const LINKED: Kinds = Kinds::of([Tag::Link, Tag::Image, Tag::HtmlBlock, Tag::CodeBlock]);

fn plain_segments(ctx: &Context<'_>, children: &[(u32, u32)]) -> Vec<(usize, usize)> {
    let mut open: Vec<&str> = Vec::new();
    let mut segments: Vec<(usize, usize)> = Vec::new();
    for &(_, child) in children {
        let node = ctx.tree.node(child);
        let text = &ctx.source.text[node.start..node.end];
        if matches!(node.kind, Kind::InlineHtml) {
            let Some(tag) = tag(node.start, text, false) else {
                continue;
            };
            if !tag.close {
                if !text.ends_with("/>") && !is_void(tag.name) {
                    open.push(tag.name);
                }
            } else if let Some(at) = open
                .iter()
                .rposition(|name| name.eq_ignore_ascii_case(tag.name))
            {
                open.truncate(at);
            }
        } else if open.is_empty() {
            match segments.last_mut() {
                Some(last) if last.1 == node.start => last.1 = node.end,
                _ => segments.push((node.start, node.end)),
            }
        }
    }
    segments
}

impl Rule for Md034 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let text = &ctx.source.text;
        if !holds_autolink(text.as_bytes()) {
            return;
        }
        let mut children: Vec<(u32, u32)> = ctx
            .tree
            .of([Tag::Text, Tag::InlineHtml])
            .filter(|(_, node)| !node.above.meets(LINKED))
            .filter_map(|(id, node)| Some((node.parent?, id)))
            .collect();
        children.sort_by_key(|&(parent, _)| parent);
        let mut labels = HashMap::new();
        for children in children.chunk_by(|a, b| a.0 == b.0) {
            let parent = children[0].0;
            let leaf = LazyCell::new(|| {
                let leaf = std::iter::once((parent, ctx.tree.node(parent)))
                    .chain(ctx.tree.ancestors(parent))
                    .find(|(_, n)| LEAVES.has(n.kind.tag()));
                let (_, leaf) = leaf.unwrap_or_else(|| (parent, ctx.tree.node(parent)));
                (leaf.start, leaf.end)
            });
            for (start, end) in plain_segments(ctx, children) {
                for (s, e) in literal_autolinks(text, start, end, |at| {
                    labels
                        .entry(*leaf)
                        .or_insert_with(|| Labels::new(ctx, *leaf))
                        .is_open_at(ctx, at)
                }) {
                    if text[..s].ends_with('<') && text[e..].starts_with('>') {
                        continue;
                    }
                    let url = &text[s..e];
                    let finding = report.context(ctx.source.line_of(s), url, false, false);
                    finding.range(ctx.source.column_of(s), utf16_len(url));
                    if !url.to_lowercase().starts_with("www.") {
                        finding.replace(s, e, format!("<{url}>"));
                    }
                }
            }
        }
    }
}

fn is_void(name: &str) -> bool {
    matches!(
        name.to_lowercase().as_str(),
        "area"
            | "base"
            | "br"
            | "col"
            | "embed"
            | "hr"
            | "img"
            | "input"
            | "link"
            | "meta"
            | "source"
            | "track"
            | "wbr"
    )
}

impl Rule for Md035 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let mut style = ctx.str_option("style", "consistent").trim();
        for (_, node) in ctx.tree.of(Tag::ThematicBreak) {
            let line = ctx.source.line_of(node.start);
            let text = ctx.source.text[node.start..ctx.source.line_range(line).1].trim_end();
            if style == "consistent" {
                style = text;
            }
            report.expected(line, style, text);
        }
    }
}

fn holds_emphasis(text: &str) -> bool {
    memchr2(b'*', b'_', text.as_bytes()).is_some()
}

impl Rule for Md036 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let punctuation: Cow<'_, str> = match ctx.option("punctuation") {
            None => Cow::Borrowed(".,;:!?。，；：！？"),
            Some(serde_json::Value::String(written)) => Cow::Borrowed(written),
            Some(other) => Cow::Owned(other.to_string()),
        };
        for (start, text) in emphasis_paragraphs(ctx.tree, &ctx.source.text, &punctuation) {
            report.context(ctx.source.line_of(start), text, false, false);
        }
        for (_, node) in ctx.tree.children(0) {
            let html = &ctx.source.text[node.start..node.end];
            if !matches!(node.kind, Kind::HtmlBlock)
                || !holds_emphasis(html)
                || is_comment_html(html)
            {
                continue;
            }
            let (reduced, map) = strip_html(html);
            if !holds_emphasis(&reduced) {
                continue;
            }
            let tree = Tree::parse(&reduced, 0);
            for (start, text) in emphasis_paragraphs(&tree, &reduced, &punctuation) {
                let line = ctx.source.line_of(node.start + map[start]);
                report.context(line, text, false, false);
            }
        }
    }
}

fn strip_html(text: &str) -> (String, Vec<usize>) {
    let mut reduced = String::with_capacity(text.len());
    let mut map = Vec::with_capacity(text.len() + 1);
    let mut skip = vec![false; text.len()];
    for (start, end) in comments(text).chain(written_tags(text)) {
        skip[start..end].fill(true);
    }
    let mut line_start = true;
    for (index, ch) in text.char_indices() {
        if skip[index] || (line_start && (ch == ' ' || ch == '\t')) {
            continue;
        }
        line_start = ch == '\n';
        reduced.push(ch);
        map.extend(std::iter::repeat_n(index, ch.len_utf8()));
    }
    map.push(text.len());
    (reduced, map)
}

fn emphasis_paragraphs<'a>(
    tree: &Tree,
    source: &'a str,
    punctuation: &str,
) -> Vec<(usize, &'a str)> {
    let is_meaningful = |kind: &Kind, text: &str| match kind {
        Kind::InlineHtml => false,
        Kind::Text | Kind::SoftBreak => !text.trim().is_empty(),
        _ => true,
    };
    tree.children(0)
        .filter(|(_, block)| matches!(block.kind, Kind::Paragraph))
        .filter_map(|(paragraph, _)| {
            let mut meaningful = tree
                .children(paragraph)
                .filter(|(_, node)| is_meaningful(&node.kind, &source[node.start..node.end]));
            let (id, node) = meaningful.next()?;
            let marker = match node.kind {
                Kind::Strong => 2,
                Kind::Emphasis => 1,
                _ => return None,
            };
            let (_, inner) = tree.only_child(id)?;
            let text = &source[node.start + marker..node.end - marker];
            (meaningful.next().is_none()
                && matches!(inner.kind, Kind::Text)
                && !text.contains('\n')
                && !text.ends_with(|c| punctuation.contains(c)))
            .then_some((node.start, text))
        })
        .collect()
}

const STYLED: Kinds = Kinds::of([
    Tag::Emphasis,
    Tag::Strong,
    Tag::Strikethrough,
    Tag::Link,
    Tag::Image,
]);

struct MarkerRun {
    parent: u32,
    at: usize,
    length: usize,
    marker: u8,
}

fn text_segments(ctx: &Context<'_>) -> Vec<(u32, usize, usize)> {
    let verbatim = Kinds::of([Tag::HtmlBlock, Tag::CodeBlock]);
    let mut segments: Vec<(u32, usize, usize)> = Vec::new();
    for (_, node) in ctx.tree.of(Tag::Text) {
        let Some(parent) = node.parent.filter(|_| !node.above.meets(verbatim)) else {
            continue;
        };
        match segments.last_mut() {
            Some(last) if last.0 == parent && last.2 == node.start => last.2 = node.end,
            _ => segments.push((parent, node.start, node.end)),
        }
    }
    segments
}

fn marker_runs(
    ctx: &Context<'_>,
    (parent, start, end): (u32, usize, usize),
    runs: &mut Vec<MarkerRun>,
) {
    let bytes = &ctx.source.text.as_bytes()[..end];
    let known = runs.len();
    let mut count = 0;
    let mut is_whole = false;
    let mut from = start;
    while let Some(found) = bytes.get(from..).and_then(|rest| memchr2(b'*', b'_', rest)) {
        let first = from + found;
        let marker = bytes[first];
        let run = bytes[first..].iter();
        let after = first + run.take_while(|&&byte| byte == marker).count();
        let at = first + usize::from(first > 0 && bytes[first - 1] == b'\\');
        let length = after - at;
        if (1..=3).contains(&length) {
            count += 1;
            is_whole = at == start && after == end;
            if !inline_spans(ctx).verbatim.hold(at) {
                runs.push(MarkerRun {
                    parent,
                    at,
                    length,
                    marker,
                });
            }
        }
        from = at + length.max(1);
    }
    if STYLED.has(ctx.tree.node(parent).kind.tag()) && !(count == 1 && is_whole) {
        runs.truncate(known);
    }
}

fn space_after_marker(ctx: &Context<'_>, report: &mut Report, run: &MarkerRun) {
    let line = ctx.source.line_of(run.at);
    let start = run.at + run.length;
    let after = &ctx.source.sanitized()[start..ctx.source.line_range(line).1];
    let text = after.trim_start();
    let space = after.len() - text.len();
    let Some(first) = text.chars().next().filter(|_| space > 0) else {
        return;
    };
    let shown = &after[..space + first.len_utf8()];
    let marker = &ctx.source.text[run.at..start];
    report
        .add(line)
        .context(format!("{marker}{shown}"))
        .range(ctx.source.column_of(start), utf16_len(shown) - 1)
        .replace(start, start + space, "");
}

fn space_before_marker(ctx: &Context<'_>, report: &mut Report, run: &MarkerRun) {
    let line = ctx.source.line_of(run.at);
    let before = &ctx.source.sanitized()[ctx.source.line_range(line).0..run.at];
    let text = before.trim_end();
    let space = before.len() - text.len();
    let Some(last) = text.chars().next_back().filter(|_| space > 0) else {
        return;
    };
    let shown = &before[text.len() - last.len_utf8()..];
    let marker = &ctx.source.text[run.at..run.at + run.length];
    let length = utf16_len(shown) - 1;
    report
        .add(line)
        .context(format!("{shown}{marker}"))
        .range(ctx.source.column_of(run.at) - length, length)
        .replace(run.at - space, run.at, "");
}

impl Rule for Md037 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let mut runs = Vec::new();
        for segment in text_segments(ctx) {
            marker_runs(ctx, segment, &mut runs);
        }
        runs.sort_by_key(|run| run.parent);
        for runs in runs.chunk_by(|a, b| a.parent == b.parent) {
            for (marker, length) in (*b"_*")
                .into_iter()
                .flat_map(|marker| (1..=3).map(move |length| (marker, length)))
            {
                let mut same = runs
                    .iter()
                    .filter(|run| run.marker == marker && run.length == length);
                while let (Some(open), Some(close)) = (same.next(), same.next()) {
                    space_after_marker(ctx, report, open);
                    space_before_marker(ctx, report, close);
                }
            }
        }
    }
}

impl Rule for Md038 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        for (_, node) in ctx.tree.of(Tag::Code) {
            let full = &ctx.source.text[node.start..node.end];
            let ticks = full.len() - full.trim_start_matches('`').len();
            let inner_start = node.start + ticks;
            let inner_end = node.end - ticks;
            let inner = &ctx.source.text[inner_start..inner_end];
            let is_space = |c: char| c == ' ' || c == '\n';
            let padded = inner.len() >= 2
                && inner.starts_with(is_space)
                && inner.ends_with(is_space)
                && !inner.chars().all(is_space);
            let (data_start, data_end) = if padded {
                (inner_start + 1, inner_end - 1)
            } else {
                (inner_start, inner_end)
            };
            if data_start >= data_end || inner.trim().is_empty() && !padded {
                continue;
            }
            let data = &ctx.source.text[data_start..data_end];
            let start_data = data.split('\n').next().unwrap_or("");
            let end_data = data.rsplit('\n').next().unwrap_or("");
            let start_ws = start_data.len() - start_data.trim_start().len();
            let start_backtick = start_data[start_ws..].starts_with('`');
            let start_count = if start_ws < start_data.len() {
                let kept = start_data[..start_ws].chars().next_back();
                start_ws
                    - kept
                        .filter(|_| start_backtick && !padded)
                        .map_or(0, char::len_utf8)
            } else {
                0
            };
            let end_ws = end_data.len() - end_data.trim_end().len();
            let end_backtick = end_data[..end_data.len() - end_ws].ends_with('`');
            let end_count = if end_ws < end_data.len() {
                let kept = end_data[end_data.len() - end_ws..].chars().next();
                end_ws
                    - kept
                        .filter(|_| end_backtick && !padded)
                        .map_or(0, char::len_utf8)
            } else {
                0
            };
            let remove_padding =
                start_count > 0 && end_count > 0 && padded && !start_backtick && !end_backtick;
            let padding = usize::from(remove_padding);
            let last = data_end.saturating_sub(1).max(data_start);
            for (at_start, count, at, start, end) in [
                (
                    true,
                    start_count,
                    data_start,
                    data_start - padding,
                    data_start + start_count,
                ),
                (
                    false,
                    end_count,
                    last,
                    data_end - end_count,
                    data_end + padding,
                ),
            ] {
                if count == 0 {
                    continue;
                }
                let length = utf16_len(&ctx.source.text[start..end]);
                report
                    .context(
                        ctx.source.line_of(at),
                        &full.replace('\n', " "),
                        at_start,
                        !at_start,
                    )
                    .range(ctx.source.column_of(start), length)
                    .replace(start, end, "")
                    .keeping_meaning();
            }
        }
    }
}

#[must_use]
pub fn label_range(ctx: &Context<'_>, start: usize, end: usize) -> Option<(usize, usize)> {
    let text = &ctx.source.text[start..end];
    let open = text.find('[')?;
    let mut depth = 0i32;
    let mut i = open;
    let bytes = text.as_bytes();
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => i += 1,
            b'[' => depth += 1,
            b']' => {
                depth -= 1;
                if depth == 0 {
                    return Some((start + open + 1, start + i));
                }
            }
            b'`' => {
                let (start, after) = backticks(bytes, i, 1)?;
                let length = after - start;
                i = backticks(bytes, after, length).map_or(after, |(close, _)| close + length);
                continue;
            }
            _ => {}
        }
        i += 1;
    }
    None
}

impl Rule for Md039 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        for (_, node) in ctx.tree.of(Tag::Link) {
            let Kind::Link { link, .. } = &node.kind else {
                continue;
            };
            if matches!(link, LinkKind::Autolink | LinkKind::Email) {
                continue;
            }
            let Some((start, end)) = label_range(ctx, node.start, node.end) else {
                continue;
            };
            let text = &ctx.source.text[start..end];
            if text.trim().len() == text.len() {
                continue;
            }
            let label_context = collapse_ws(&ctx.source.text[start - 1..=end]);
            if text.trim_start().len() != text.len() {
                let lead = text.len() - text.trim_start_matches([' ', '\t']).len();
                if lead > 0 {
                    report
                        .context(ctx.source.line_of(start), &label_context, true, false)
                        .range(ctx.source.column_of(start), lead)
                        .replace(start, start + lead, "");
                } else {
                    report.context(ctx.source.line_of(start) + 1, &label_context, true, false);
                }
            }
            if text.trim_end().len() != text.len() {
                let trail = text.len() - text.trim_end_matches([' ', '\t']).len();
                if trail > 0 {
                    report
                        .context(ctx.source.line_of(end), &label_context, false, true)
                        .range(ctx.source.column_of(end) - trail, trail)
                        .replace(end - trail, end, "");
                } else {
                    report.context(
                        ctx.source.line_of(end).saturating_sub(1),
                        &label_context,
                        false,
                        true,
                    );
                }
            }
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

impl Rule for Md042 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        for (_, node) in ctx.tree.of(Tag::Link) {
            let Kind::Link {
                link, destination, ..
            } = &node.kind
            else {
                continue;
            };
            if matches!(link, LinkKind::Autolink | LinkKind::Email) {
                continue;
            }
            let empty = match link {
                LinkKind::Inline => {
                    let raw = &ctx.source.text[node.start..node.end];
                    let resource = raw.rfind("](").map_or("", |p| &raw[p + 2..raw.len() - 1]);
                    let dest = resource.trim();
                    let dest = dest
                        .strip_prefix('<')
                        .and_then(|d| d.split_once('>'))
                        .map_or_else(|| dest.split_whitespace().next().unwrap_or(""), |(d, _)| d);
                    dest.is_empty() || dest.trim() == "#"
                }
                _ => destination == "#",
            };
            if empty {
                let text = &ctx.source.text[node.start..node.end];
                report
                    .context(ctx.source.line_of(node.start), text, false, false)
                    .range(ctx.source.column_of(node.start), utf16_len(text));
            }
        }
    }
}

impl Rule for Md045 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        for (_, node) in ctx.tree.of(Tag::Image) {
            let Some((start, end)) = label_range(ctx, node.start, node.end) else {
                continue;
            };
            if start == end {
                let first = ctx.source.line_of(node.start);
                let last = ctx.source.line_of(node.end - 1);
                let finding = report.add(first);
                if first == last {
                    finding.range(
                        ctx.source.column_of(node.start),
                        utf16_len(&ctx.source.text[node.start..node.end]),
                    );
                }
            }
        }
        for tag in html_tags(ctx) {
            if !tag.close
                && tag.name.eq_ignore_ascii_case("img")
                && attribute(tag.text, "alt").is_none()
                && attribute(tag.text, "aria-hidden")
                    .is_none_or(|hidden| !hidden.eq_ignore_ascii_case("true"))
            {
                report
                    .add(ctx.source.line_of(tag.start))
                    .range(ctx.source.column_of(tag.start), first_line_len(tag.text));
            }
        }
    }
}

fn emphasis_style(ctx: &Context<'_>, report: &mut Report, strong: bool, configured: &str) {
    let mut style = if configured.is_empty() {
        "consistent"
    } else {
        configured
    };
    let (kind, width) = if strong {
        (Tag::Strong, 2)
    } else {
        (Tag::Emphasis, 1)
    };
    for (_, node) in ctx.tree.of(kind) {
        let Some(first) = ctx.source.text[node.start..].chars().next() else {
            continue;
        };
        let markup = if first == '*' {
            "asterisk"
        } else {
            "underscore"
        };
        if style == "consistent" {
            style = markup;
        }
        if style == markup {
            continue;
        }
        let intraword = |c: Option<char>| c.is_some_and(|c| c.is_ascii_alphanumeric() || c == '_');
        let before = ctx.source.text[..node.start]
            .chars()
            .next_back()
            .filter(|&c| c != '\n');
        let after = ctx.source.text[node.end..]
            .chars()
            .next()
            .filter(|&c| c != '\n');
        if style == "underscore" && (intraword(before) || intraword(after)) {
            continue;
        }
        let marker = if style == "asterisk" { "*" } else { "_" }.repeat(width);
        let inner = &ctx.source.text[node.start + width..node.end - width];
        for start in [node.start, node.end - width] {
            report
                .add(ctx.source.line_of(start))
                .detail(format!("Expected: {style}; Actual: {markup}"))
                .range(ctx.source.column_of(start), width)
                .replace(node.start, node.end, format!("{marker}{inner}{marker}"))
                .keeping_meaning();
        }
    }
}

impl Rule for Md049 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        emphasis_style(ctx, report, false, ctx.str_option("style", "consistent"));
    }
}

impl Rule for Md050 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        emphasis_style(ctx, report, true, ctx.str_option("style", "consistent"));
    }
}

struct Labels {
    leaf: (usize, usize),
    code: Spans,
    open: Spans,
}

impl Labels {
    fn new(ctx: &Context<'_>, (start, end): (usize, usize)) -> Self {
        let text = &ctx.source.text;
        let leaf = (start, end);
        if memchr(b'[', &text.as_bytes()[start..end]).is_none() {
            return Self {
                leaf,
                code: Spans::default(),
                open: Spans::default(),
            };
        }
        let code = code_span_ranges(&text[start..end]).map(|(s, e)| (start + s, start + e));
        let code = Spans::new(code.collect());
        let verbatim = &inline_spans(ctx).verbatim;
        let mut open = Vec::new();
        let mut depth = 0usize;
        let mut opened = start;
        let mut at = start;
        while at < end {
            if let Some(after) = code.end_of(at).or_else(|| verbatim.end_of(at)) {
                at = after;
                continue;
            }
            match text.as_bytes()[at] {
                b'\\' => at += 1,
                b'[' => {
                    depth += 1;
                    if depth == 1 {
                        opened = at + 1;
                    }
                }
                b']' if depth > 0 => {
                    depth -= 1;
                    if depth == 0 {
                        open.push((opened, at + 1));
                    }
                }
                _ => {}
            }
            at += 1;
        }
        if depth > 0 {
            open.push((opened, end + 1));
        }
        Self {
            leaf,
            code,
            open: Spans::new(open),
        }
    }

    fn is_open_at(&self, ctx: &Context<'_>, at: usize) -> bool {
        if self.code.hold(at) {
            Self::new(ctx, (self.leaf.0, at)).open.hold(at)
        } else {
            self.open.hold(at)
        }
    }
}

#[must_use]
pub fn bare_urls(text: &str) -> Vec<(usize, usize)> {
    literal_autolinks(text, 0, text.len(), |_| false)
}

#[must_use]
pub fn html_text_runs(text: &str) -> Vec<(usize, usize)> {
    let mut covered: Vec<(usize, usize)> = comments(text).chain(written_tags(text)).collect();
    covered.sort_unstable();
    let mut runs = Vec::new();
    let mut at = 0;
    for (start, end) in covered {
        if start > at {
            runs.push((at, start));
        }
        at = at.max(end);
    }
    if at < text.len() {
        runs.push((at, text.len()));
    }
    runs
}
