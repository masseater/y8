use std::collections::HashMap;
use std::sync::{Arc, LazyLock, RwLock};

use memchr::{memchr, memmem};
use regex::Regex;

use crate::lines::{LineCursor, LineSet};
pub use crate::parsed::{Heading, HeadingStyle};
use crate::parsed::{InlineSpans, Spans};
use crate::rule::{Context, Finding, Report};
use y8_core::{Kind, Kinds, Node, Source, Tag, Tree, after_quotes};

const TAB_STOP: usize = 4;

const IGNORED_BLOCKS: Kinds = Kinds::of([Tag::CodeBlock, Tag::HtmlBlock, Tag::MathBlock]);

const WRITTEN: Kinds = Kinds::of([
    Tag::Paragraph,
    Tag::Heading,
    Tag::CodeBlock,
    Tag::HtmlBlock,
    Tag::MathBlock,
    Tag::Table,
    Tag::ThematicBreak,
    Tag::Text,
    Tag::Code,
    Tag::InlineHtml,
    Tag::Html,
    Tag::Math,
    Tag::Link,
    Tag::Image,
    Tag::Emphasis,
    Tag::Strong,
    Tag::Strikethrough,
]);

fn last_before_breaks(source: &Source, node: &Node) -> usize {
    let written = source.text[node.start..node.end].trim_end_matches('\n');
    node.start + written.len().saturating_sub(1)
}

#[must_use]
pub fn lines_of(source: &Source, node: &Node) -> (usize, usize) {
    let first = source.line_of(node.start);
    if node.end <= source.line_range(first).1 {
        (first, first)
    } else {
        (first, source.line_of(last_before_breaks(source, node)))
    }
}

fn atx_closed(line: &str) -> bool {
    let trimmed = line.trim_end_matches([' ', '\t']);
    let rest = trimmed.trim_start_matches('#');
    !rest.is_empty() && rest.ends_with('#') && trimmed.trim_end_matches('#').ends_with([' ', '\t'])
}

#[must_use]
pub fn atx_content(line: &str) -> (usize, usize) {
    let open = line.len() - line.trim_start_matches('#').len();
    let start = line.len() - line[open..].trim_start_matches([' ', '\t']).len();
    let trimmed = line.trim_end_matches([' ', '\t']);
    if trimmed.len() <= open {
        return (start, start);
    }
    let without = trimmed.trim_end_matches('#');
    let end = if without.len() < trimmed.len()
        && (without.len() <= open || without.ends_with([' ', '\t']))
    {
        without.trim_end_matches([' ', '\t']).len()
    } else {
        trimmed.len()
    };
    (start, end.max(start))
}

fn heading_text(tree: &Tree, source: &Source, id: u32, lines: (usize, usize)) -> String {
    let node = tree.node(id);
    let (start, end) = if matches!(node.kind, Kind::Heading { setext: true, .. }) {
        let last = lines.1.saturating_sub(1).max(lines.0);
        (node.start, source.line_range(last).1)
    } else {
        let (_, line_end) = source.line_range(lines.0);
        let (start, end) = atx_content(&source.text[node.start..line_end]);
        (node.start + start, node.start + end)
    };
    let mut text = String::new();
    let mut at = start;
    for (_, child) in tree.descendants(id) {
        if matches!(child.kind, Kind::InlineHtml) && child.start >= at && child.end <= end {
            text.push_str(&source.text[at..child.start]);
            at = child.end;
        }
    }
    text.push_str(source.text.get(at..end).unwrap_or_default());
    let lines: Vec<&str> = text.split('\n').map(after_quotes).collect();
    lines.join(" ").trim().to_owned()
}

#[must_use]
pub fn headings<'c>(ctx: &Context<'c>) -> &'c [Heading] {
    ctx.cache.headings.get_or_init(|| compute_headings(ctx))
}

fn compute_headings(ctx: &Context<'_>) -> Vec<Heading> {
    ctx.tree
        .of(Tag::Heading)
        .filter_map(|(id, node)| match node.kind {
            Kind::Heading { level, setext } => {
                let (first, last) = lines_of(ctx.source, node);
                let style = if setext {
                    HeadingStyle::Setext
                } else if atx_closed(&ctx.source.text[node.start..ctx.source.line_range(first).1]) {
                    HeadingStyle::AtxClosed
                } else {
                    HeadingStyle::Atx
                };
                Some(Heading {
                    id,
                    first,
                    last,
                    level,
                    style,
                    text: heading_text(ctx.tree, ctx.source, id, (first, last)),
                })
            }
            _ => None,
        })
        .collect()
}

fn quote_marks(line: &str, quotes: usize) -> String {
    let mut marks = String::new();
    let mut left = quotes;
    for c in line.chars() {
        let is_marker = matches!(
            c,
            ' ' | '\t' | '>' | '-' | '+' | '*' | '.' | ')' | '0'..='9'
        );
        if left == 0 || !is_marker {
            break;
        }
        marks.push(if c == '>' { '>' } else { ' ' });
        left -= usize::from(c == '>');
    }
    marks.trim_end().to_owned()
}

fn quotes_around(ctx: &Context<'_>, place: usize) -> usize {
    let bounds = ctx.cache.quotes.get_or_init(|| {
        let quotes = ctx.tree.of(Tag::BlockQuote);
        let (mut starts, mut lasts): (Vec<_>, Vec<_>) = quotes
            .map(|(_, node)| (node.start, last_before_breaks(ctx.source, node)))
            .unzip();
        starts.sort_unstable();
        lasts.sort_unstable();
        [starts, lasts]
    });
    let [begun, over] = bounds
        .each_ref()
        .map(|places| places.partition_point(|&bound| bound <= place));
    begun - over
}

pub fn insert_blank_lines(ctx: &Context<'_>, finding: &mut Finding, before: usize, count: usize) {
    let (_, end) = ctx.source.line_range(before - 1);
    let around = quotes_around(ctx, end);
    let marks = [before - 1, before]
        .map(|line| quote_marks(ctx.source.line(line), around))
        .into_iter()
        .max_by_key(|marks| marks.matches('>').count())
        .unwrap_or_default();
    finding
        .replace(end, end, format!("\n{marks}").repeat(count))
        .keeping_meaning();
}

#[must_use]
pub fn block_lines(ctx: &Context<'_>, kinds: impl Into<Kinds>) -> LineSet {
    let mut lines = LineSet::new(ctx.source);
    let mut cursor = LineCursor::new(ctx.source);
    let mut added = 0..0;
    for (_, node) in ctx.tree.of(kinds) {
        if added.start <= node.start && node.end <= added.end {
            continue;
        }
        let last = last_before_breaks(ctx.source, node);
        lines.add(cursor.line_of(node.start), cursor.line_of(last));
        added = node.start..last + 1;
    }
    lines
}

#[must_use]
pub fn code_lines<'c>(ctx: &Context<'c>) -> &'c LineSet {
    ctx.cache
        .code_lines
        .get_or_init(|| block_lines(ctx, Tag::CodeBlock))
}

#[must_use]
pub fn ignored_lines<'c>(ctx: &Context<'c>) -> &'c LineSet {
    ctx.cache
        .ignored_lines
        .get_or_init(|| block_lines(ctx, IGNORED_BLOCKS))
}

fn shows_something(text: &str) -> bool {
    text.chars().any(|c| c != '>' && !c.is_whitespace())
}

fn without_comments(line: &str) -> String {
    let mut rest = line.to_owned();
    loop {
        match (rest.find("<!--"), rest.find("-->")) {
            (Some(start), Some(end)) if start < end => {
                rest.drain(start..end + 3);
            }
            (Some(start), None) => rest.truncate(start),
            (start, Some(_)) => {
                let last = rest[..start.unwrap_or(rest.len())].rfind("-->");
                rest.drain(..last.map_or(0, |last| last + 3));
            }
            (None, None) => return rest,
        }
    }
}

#[must_use]
pub fn is_blank_line(line: &str) -> bool {
    !shows_something(line)
        || memmem::find(line.as_bytes(), b"--").is_some()
            && !shows_something(&without_comments(line))
}

#[must_use]
pub fn is_blank_at(ctx: &Context<'_>, line: usize) -> bool {
    line >= ctx.source.line_count()
        || is_blank_line(ctx.masked_line(line))
        || is_blank_line(ctx.source.line(line))
}

fn is_apart(ctx: &Context<'_>, line: Option<usize>) -> bool {
    line.is_none_or(|line| line < ctx.source.body_line || is_blank_at(ctx, line))
}

pub fn blank_line_above(ctx: &Context<'_>, report: &mut Report, first: usize) {
    if !is_apart(ctx, first.checked_sub(1)) {
        let finding = report.context(first, ctx.masked_line(first).trim(), false, false);
        insert_blank_lines(ctx, finding, first, 1);
    }
}

pub fn blank_line_below(ctx: &Context<'_>, report: &mut Report, last: usize) {
    if !is_apart(ctx, Some(last + 1)) {
        let finding = report.context(last, ctx.masked_line(last).trim(), false, false);
        insert_blank_lines(ctx, finding, last + 1, 1);
    }
}

#[must_use]
pub fn columns_after(columns: usize, written: &str) -> usize {
    written.chars().fold(columns, |columns, c| {
        columns
            + if c == '\t' {
                TAB_STOP - columns % TAB_STOP
            } else {
                1
            }
    })
}

fn gives_title(line: &str) -> bool {
    let name = line.trim_start();
    let name = name.strip_prefix('"').unwrap_or(name);
    name.split_at_checked("title".len())
        .is_some_and(|(name, rest)| {
            name.eq_ignore_ascii_case("title")
                && rest
                    .strip_prefix('"')
                    .unwrap_or(rest)
                    .trim_start()
                    .starts_with([':', '='])
        })
}

#[must_use]
pub fn front_matter_has_title(ctx: &Context<'_>) -> bool {
    let has_line = |gives_title: &dyn Fn(&str) -> bool| {
        (0..ctx.source.body_line).any(|index| gives_title(ctx.source.line(index)))
    };
    match ctx
        .option("front_matter_title")
        .and_then(serde_json::Value::as_str)
    {
        None => *ctx.cache.title.get_or_init(|| has_line(&gives_title)),
        Some("") => false,
        Some(pattern) => cached_regex(&format!("(?i){pattern}"))
            .is_some_and(|title| has_line(&|line| title.is_match(line))),
    }
}

#[must_use]
pub fn is_comment_html(text: &str) -> bool {
    text.trim_end_matches('\n')
        .strip_prefix("<!--")
        .and_then(|text| text.strip_suffix("-->"))
        .is_some_and(|comment| {
            !comment.starts_with('>') && !comment.starts_with("->") && !comment.ends_with('-')
        })
}

#[must_use]
pub fn definition_lines<'c>(ctx: &Context<'c>) -> &'c LineSet {
    ctx.cache
        .definition_lines
        .get_or_init(|| compute_definition_lines(ctx))
}

fn compute_definition_lines(ctx: &Context<'_>) -> LineSet {
    let mut defined = LineSet::new(ctx.source);
    for definition in &ctx.tree.definitions {
        let last = definition.end.saturating_sub(1).max(definition.start);
        defined.add(
            ctx.source.line_of(definition.start),
            ctx.source.line_of(last),
        );
    }
    let written = block_lines(ctx, WRITTEN);
    for index in ctx.source.body_lines().filter(|&line| !written.has(line)) {
        let line = ctx.source.line(index);
        let text = after_quotes(line)
            .trim_start_matches(|c: char| c.is_ascii_digit())
            .trim_start_matches(['-', '*', '+', '.', ')'])
            .trim_start();
        if !text.is_empty() && !is_blank_line(line) {
            defined.add(index, index);
        }
    }
    defined
}

#[must_use]
pub fn inline_spans<'c>(ctx: &Context<'c>) -> &'c InlineSpans {
    ctx.cache.spans.get_or_init(|| compute_inline_spans(ctx))
}

fn compute_inline_spans(ctx: &Context<'_>) -> InlineSpans {
    let bytes = ctx.source.text.as_bytes();
    let mut verbatim: Vec<(usize, usize)> = ctx
        .tree
        .of([Tag::Code, Tag::Math])
        .map(|(_, node)| (node.start, node.end))
        .collect();
    let mut math = Vec::new();
    if memchr(b'$', bytes).is_some() {
        math.extend(verbatim.iter().filter(|span| bytes[span.0] == b'$'));
        let read = Spans::new(verbatim.clone());
        for (_, leaf) in ctx.tree.of([Tag::Paragraph, Tag::Heading, Tag::TableCell]) {
            pair_dollars(&dollar_runs(bytes, leaf, &read), &mut math);
        }
        verbatim.extend_from_slice(&math);
    }
    InlineSpans {
        verbatim: Spans::new(verbatim),
        math: Spans::new(math),
    }
}

fn dollar_runs(bytes: &[u8], leaf: &Node, read: &Spans) -> Vec<(usize, usize)> {
    let mut runs = Vec::new();
    let mut at = leaf.start;
    while let Some(found) = bytes.get(at..leaf.end).and_then(|rest| memchr(b'$', rest)) {
        let start = at + found;
        if let Some(end) = read.end_of(start) {
            at = end;
            continue;
        }
        let run = bytes[start..leaf.end].iter();
        let length = run.take_while(|&&byte| byte == b'$').count();
        if start == 0 || bytes[start - 1] != b'\\' {
            runs.push((start, length));
        }
        at = start + length;
    }
    runs
}

fn pair_dollars(runs: &[(usize, usize)], spans: &mut Vec<(usize, usize)>) {
    let mut used = vec![false; runs.len()];
    for open in 0..runs.len() {
        if used[open] {
            continue;
        }
        let close = (open + 1..runs.len()).find(|&at| !used[at] && runs[at].1 == runs[open].1);
        if let Some(close) = close {
            used[close] = true;
            spans.push((runs[open].0, runs[close].0 + runs[close].1));
        }
    }
}

type Compiled = RwLock<HashMap<String, Option<Arc<Regex>>>>;

static COMPILED: LazyLock<Compiled> = LazyLock::new(Default::default);

#[must_use]
pub fn cached_regex(pattern: &str) -> Option<Arc<Regex>> {
    if let Some(found) = COMPILED
        .read()
        .ok()
        .and_then(|cache| cache.get(pattern).cloned())
    {
        return found;
    }
    let compiled = Regex::new(pattern).ok().map(Arc::new);
    if let Ok(mut cache) = COMPILED.write() {
        cache.insert(pattern.to_owned(), compiled.clone());
    }
    compiled
}

#[cfg(test)]
mod tests {
    use crate::apply_fixes::{defaults, fixed};

    #[test]
    fn a_blank_line_stands_in_the_quotes_of_both_lines_around_it() {
        for (name, written, expected) in [
            ("MD022", "# a\n+ > # b\n", "# a\n\n+ > # b\n"),
            ("MD022", "> # a\n> b\n", "> # a\n>\n> b\n"),
            ("MD022", "- > a\n  > # b\n", "- > a\n  >\n  > # b\n"),
            ("MD031", "a\n- > ```\n  > ```\n", "a\n\n- > ```\n  > ```\n"),
            ("MD032", "> - a\n# b\n", "> - a\n\n# b\n"),
            (
                "MD058",
                "> | a |\n> | - |\n- b\n",
                "> | a |\n> | - |\n\n- b\n",
            ),
        ] {
            assert_eq!(
                fixed(&defaults(&[name]), written).as_deref(),
                Some(expected),
                "{name} {written:?}"
            );
        }
    }
}
