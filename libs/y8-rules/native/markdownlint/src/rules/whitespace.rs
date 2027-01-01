use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use memchr::{memchr, memmem};
use regex::Regex;

use super::blocks::code_blocks;
use super::common::{
    block_lines, code_lines, columns_after, definition_lines, ignored_lines, inline_spans,
    is_blank_line, lines_of,
};
use super::headings::rule;
use super::inline::bare_urls;
use super::lists::lists;
use crate::columns::utf16_len;
use crate::lines::{LineCursor, LineSet};
use crate::parsed::Spans;
use crate::rule::{Context, Report, Rule, RuleMeta};
use y8_core::{Kind, Tag};

rule!(Md009, "MD009", "Trailing spaces");
rule!(Md010, "MD010", "Hard tabs");
rule!(Md011, "MD011", "Reversed link syntax");
rule!(Md012, "MD012", "Multiple consecutive blank lines");
rule!(Md013, "MD013", "Line length");
rule!(
    Md047,
    "MD047",
    "Files should end with a single newline character"
);

fn code_content_lines(ctx: &Context<'_>) -> LineSet {
    let mut lines = LineSet::new(ctx.source);
    for block in code_blocks(ctx) {
        let (first, mut last) = block.content;
        while !block.fenced && last + 1 < ctx.source.line_count() {
            let next = ctx.source.line(last + 1);
            if !next.trim().is_empty() || !(next.starts_with("    ") || next.starts_with('\t')) {
                break;
            }
            last += 1;
        }
        lines.add(first, last);
    }
    lines
}

fn lines_of_items(ctx: &Context<'_>) -> LineSet {
    let mut lines = LineSet::new(ctx.source);
    for (id, node) in ctx.tree.of(Tag::List) {
        let (first, last) = lines_of(ctx.source, node);
        lines.add(first, last);
        for (_, item) in ctx.tree.children(id) {
            let (first, last) = lines_of(ctx.source, item);
            let empty = (first + 1..=last)
                .rev()
                .take_while(|&line| ctx.masked_line(line).trim().is_empty())
                .count();
            if empty > 0 {
                lines.remove(last + 1 - empty, last);
            }
        }
    }
    lines
}

fn continued_lines(ctx: &Context<'_>, kind: Tag) -> LineSet {
    let mut lines = LineSet::new(ctx.source);
    for (_, node) in ctx.tree.of(kind) {
        let (first, last) = lines_of(ctx.source, node);
        if last > first {
            lines.add(first, last - 1);
        }
    }
    lines
}

impl Rule for Md009 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let br_spaces = ctx.uint_option("br_spaces", 2) as usize;
        let include_code = ctx.bool_option("code_blocks", false);
        let list_empty = ctx.bool_option("list_item_empty_lines", false);
        let strict = ctx.bool_option("strict", false);
        let code = (!include_code).then(|| code_content_lines(ctx));
        let items = list_empty.then(|| lines_of_items(ctx));
        let continued = strict.then(|| {
            (
                continued_lines(ctx, Tag::Paragraph),
                continued_lines(ctx, Tag::Code),
            )
        });
        let expected = if br_spaces < 2 { 0 } else { br_spaces };
        let mut breaks = LineSet::new(ctx.source);
        for (_, node) in ctx.tree.of(Tag::HardBreak) {
            let line = ctx.source.line_of(node.start);
            breaks.add(line, line);
        }
        for index in ctx.source.body_lines() {
            let line = ctx.masked_line(index);
            if line.as_bytes().last().is_none_or(u8::is_ascii_graphic)
                || code.as_ref().is_some_and(|code| code.has(index))
                || items.as_ref().is_some_and(|items| items.has(index))
            {
                continue;
            }
            let text = line.trim_end();
            let trailing = utf16_len(&line[text.len()..]);
            let is_allowed = expected == trailing
                && continued
                    .as_ref()
                    .is_none_or(|(paragraphs, codes)| paragraphs.has(index) && !codes.has(index));
            if trailing == 0 || is_allowed {
                continue;
            }
            let or_none = if expected == 0 { "" } else { "0 or " };
            let end = ctx.source.line_range(index).1;
            let kept = if breaks.has(index) { expected } else { 0 };
            report
                .add(index)
                .detail(format!("Expected: {or_none}{expected}; Actual: {trailing}"))
                .range(utf16_len(text) + 1, trailing)
                .replace(end - (line.len() - text.len()), end, " ".repeat(kept))
                .keeping_meaning();
        }
    }
}

fn after_indentation(ctx: &Context<'_>, from: usize) -> usize {
    let (_, end) = ctx.source.line_range(ctx.source.line_of(from));
    let rest = &ctx.source.text[from..end];
    end - rest.trim_start_matches([' ', '\t', '>']).len()
}

fn indentation_ends(ctx: &Context<'_>) -> HashMap<usize, usize> {
    let mut ends = HashMap::new();
    for item in lists(ctx).iter().flat_map(|list| &list.items) {
        let end = after_indentation(ctx, item.value.1 + 1);
        ends.entry(item.line)
            .and_modify(|last: &mut usize| *last = end.max(*last))
            .or_insert(end);
    }
    for (block, _) in ctx.tree.of([Tag::CodeBlock, Tag::HtmlBlock]) {
        let mut in_block = HashMap::new();
        for (_, node) in ctx.tree.children(block) {
            let (first, last) = lines_of(ctx.source, node);
            for line in first..=last {
                let start = ctx.source.line_range(line).0.max(node.start);
                let end = after_indentation(ctx, start);
                let is_like_fence = ["```", "~~~"]
                    .iter()
                    .any(|fence| ctx.source.text[end..].starts_with(fence));
                let written = if is_like_fence { end } else { start };
                in_block.entry(line).or_insert(written);
            }
        }
        ends.extend(in_block);
    }
    ends
}

impl Rule for Md010 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        if memchr(b'\t', ctx.source.text.as_bytes()).is_none() {
            return;
        }
        let include_code = ctx
            .option("code_blocks")
            .is_none_or(|v| v.as_bool().unwrap_or(true));
        let spaces_per_tab =
            usize::try_from(ctx.uint_option("spaces_per_tab", 1)).unwrap_or(usize::MAX);
        let ignore_languages: HashSet<String> = ctx
            .strings_option("ignore_code_languages")
            .unwrap_or_default()
            .into_iter()
            .map(|l| l.to_lowercase())
            .collect();
        let mut excluded = Vec::new();
        for block in code_blocks(ctx) {
            let is_ignored = match &block.node.kind {
                Kind::CodeBlock { fenced: true, info } if !ignore_languages.is_empty() => {
                    let language = info.split_whitespace().next().unwrap_or("");
                    ignore_languages.contains(&language.to_lowercase())
                }
                _ => false,
            };
            let (first, last) = block.content;
            if (!include_code || is_ignored) && first <= last {
                excluded.push((
                    ctx.source.line_range(first).0,
                    ctx.source.line_range(last).1,
                ));
            }
        }
        if !include_code {
            let spans = ctx.tree.of(Tag::Code);
            excluded.extend(spans.map(|(_, node)| (node.start, node.end)));
        }
        let excluded = Spans::new(excluded);
        let indentation_ends = indentation_ends(ctx);
        let code = code_lines(ctx);
        for index in ctx.source.body_lines() {
            let line = ctx.masked_line(index);
            let line_start = ctx.source.line_range(index).0;
            let mut at = 0;
            let mut columns = 0;
            let mut column = 1;
            while let Some(found) = line[at..].find('\t') {
                let start = at + found;
                columns = columns_after(columns, &line[at..start]);
                column += utf16_len(&line[at..start]);
                let length = line[start..].len() - line[start..].trim_start_matches('\t').len();
                let place = line_start + start;
                if !excluded.overlap(place, place + length) {
                    let indenting = indentation_ends
                        .get(&index)
                        .copied()
                        .unwrap_or_else(|| after_indentation(ctx, line_start))
                        .saturating_sub(place)
                        .min(length);
                    let filled = columns_after(columns, &line[start..][..indenting]) - columns;
                    let is_trailing = line[start..].trim().is_empty() && !code.has(index);
                    let (from, spaces) = if is_trailing {
                        (line.trim_end().len(), 0)
                    } else {
                        (start, filled + (length - indenting) * spaces_per_tab)
                    };
                    report
                        .add(index)
                        .detail(format!("Column: {column}"))
                        .range(column, length)
                        .replace(line_start + from, place + length, " ".repeat(spaces));
                }
                at = start + length;
                columns = columns_after(columns, &line[start..at]);
                column += length;
            }
        }
    }
}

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
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let clean = ctx.sanitized();
        let mut cursor = LineCursor::new(ctx.source);
        let mut from = ctx.source.body_start;
        let mut next = from;
        let mut bracket = from;
        while let Some(found) = memmem::find(&clean.as_bytes()[next..], b")[") {
            let close = next + found;
            next = close + 2;
            let index = cursor.line_of(close);
            if ignored_lines(ctx).has(index) {
                continue;
            }
            let line = ctx.masked_line(index);
            let (line_start, line_end) = ctx.source.line_range(index);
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
                || inline_spans(ctx).verbatim.overlap(line_start + open, from)
            {
                continue;
            }
            let text = &line[open..end];
            let written = ctx.source.line(index);
            let link = format!(
                "[{}]({})",
                &written[open + 1..closing],
                &written[closing + 2..end - 1]
            );
            report
                .add(index)
                .detail(text)
                .range(utf16_len(&line[..open]) + 1, utf16_len(text))
                .replace(line_start + open, from, link);
        }
    }
}

impl Rule for Md012 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let maximum = ctx.uint_option("maximum", 1);
        let code = code_lines(ctx);
        let mut count = 0u64;
        for index in ctx.source.body_lines() {
            if !ctx.masked_line(index).trim_start().is_empty() || code.has(index) {
                count = 0;
                continue;
            }
            count += 1;
            if maximum < count {
                report
                    .expected(index, &maximum, &count)
                    .map(|finding| finding.delete_line(ctx.source, index).keeping_meaning());
            }
        }
    }
}

static NOT_WRAPPABLE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(?:[#>\s]*\s)?\S*$").expect("md013"));
static LAST_RUN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[^\t\n\x0C\r ]*$").expect("md013"));

fn lines_of_links_only(ctx: &Context<'_>, touches_long: impl Fn(usize, usize) -> bool) -> LineSet {
    let mut links = block_lines(ctx, [Tag::Link, Tag::Image]);
    let mut data = LineSet::new(ctx.source);
    let add = |lines: &mut LineSet, start: usize, end: usize| {
        lines.add(ctx.source.line_of(start), ctx.source.line_of(end - 1));
    };
    for (id, node) in ctx.tree.of(Tag::Text) {
        if !touches_long(node.start, node.end)
            || ctx
                .tree
                .inside(id, [Tag::Link, Tag::Image, Tag::CodeBlock, Tag::HtmlBlock])
        {
            continue;
        }
        let urls = bare_urls(&ctx.source.text[node.start..node.end]);
        for &(start, end) in &urls {
            add(&mut links, node.start + start, node.start + end);
        }
        let paragraph = node
            .parent
            .is_some_and(|p| matches!(ctx.tree.node(p).kind, Kind::Paragraph | Kind::ListItem));
        if !paragraph {
            continue;
        }
        let mut at = node.start;
        for (start, end) in urls
            .iter()
            .map(|&(start, end)| (node.start + start, node.start + end))
            .chain([(node.end, node.end)])
        {
            if start > at {
                add(&mut data, at, start);
            }
            at = end;
        }
    }
    for line in ctx.source.body_lines().filter(|&line| data.has(line)) {
        links.remove(line, line);
    }
    links
}

impl Rule for Md013 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let line_length = ctx.uint_option("line_length", 80) as usize;
        let heading_length = ctx.uint_option("heading_line_length", line_length as u64) as usize;
        let code_length = ctx.uint_option("code_block_line_length", line_length as u64) as usize;
        let strict = ctx.bool_option("strict", false);
        let stern = ctx.bool_option("stern", false);
        let include_code = ctx.bool_option("code_blocks", true);
        let include_tables = ctx.bool_option("tables", true);
        let include_headings = ctx.bool_option("headings", true);
        let shortest = [line_length, heading_length, code_length]
            .into_iter()
            .filter(|&m| m > 0)
            .min()
            .unwrap_or(0);
        let long: Vec<bool> = (0..ctx.source.line_count())
            .map(|index| shortest > 0 && ctx.masked_line(index).len() >= shortest)
            .collect();
        if !ctx.source.body_lines().any(|index| long[index]) {
            return;
        }
        let touches_long = |start: usize, end: usize| {
            (ctx.source.line_of(start)..=ctx.source.line_of(end.saturating_sub(1).max(start)))
                .any(|line| long[line])
        };
        let headings = block_lines(ctx, Tag::Heading);
        let tables = block_lines(ctx, Tag::Table);
        let links = lines_of_links_only(ctx, touches_long);
        let definitions = definition_lines(ctx);
        let footnotes = block_lines(ctx, Tag::FootnoteDefinition);
        for index in ctx.source.body_lines() {
            if !long[index] {
                continue;
            }
            let line = ctx.masked_line(index);
            let is_heading = headings.has(index);
            let in_code = code_lines(ctx).has(index);
            let in_table = tables.has(index);
            let max = if in_code {
                code_length
            } else if is_heading {
                heading_length
            } else {
                line_length
            };
            let text_len = if strict || stern {
                utf16_len(line)
            } else {
                utf16_len(&LAST_RUN.replace(line, "#"))
            };
            let length = utf16_len(line);
            if max > 0
                && (include_code || !in_code)
                && (include_tables || !in_table)
                && (include_headings || !is_heading)
                && !definitions.has(index)
                && !footnotes.has(index)
                && (strict || ((!stern || !NOT_WRAPPABLE.is_match(line)) && !links.has(index)))
                && text_len > max
            {
                report
                    .expected(index, &max, &length)
                    .map(|f| f.range(max + 1, length - max));
            }
        }
    }
}

impl Rule for Md047 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let last = ctx.source.line_count() - 1;
        let line = ctx.masked_line(last);
        if !is_blank_line(line) {
            let end = ctx.source.text.len();
            report
                .add(last)
                .range(utf16_len(line), 1)
                .replace(end, end, "\n");
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use crate::apply_fixes::{calls, defaults, fixed};

    #[test]
    fn a_tab_that_indents_becomes_spaces_up_to_its_tab_stop() {
        for (names, written, expected) in [
            (
                &["MD010"][..],
                "- a\n\t- b\n\t\t- c\n",
                "- a\n    - b\n        - c\n",
            ),
            (
                &["MD010", "MD007"],
                "- a\n\t- b\n\t\t- c\n",
                "- a\n  - b\n    - c\n",
            ),
            (
                &["MD010", "MD030"],
                "1.\ta\n\n\tmore\n\n2.\tb\n",
                "1. a\n\n   more\n\n2. b\n",
            ),
            (&["MD010"], ">\t- a\n>\t- b\n", ">   - a\n>   - b\n"),
            (&["MD010"], "a\tb\n\n\t\tc\td\n", "a b\n\n     c d\n"),
            (&["MD010"], "a\t\t\nb \t\n", "a\nb\n"),
            (&["MD010"], "a  \t\nb\t  \nc\n", "a\nb  \nc\n"),
            (&["MD010"], "```\na\t\n```\n", "```\na \n```\n"),
            (
                &["MD010"],
                "```md\n- a\n\t```\n\tb\n```\n",
                "```md\n- a\n    ```\n b\n```\n",
            ),
            (
                &["MD010"],
                "- a\n\n\t```make\n\tall:\n\t\techo\n\t```\n",
                "- a\n\n    ```make\n    all:\n     echo\n    ```\n",
            ),
            (
                &["MD010"],
                "<ul>\n\t<li>\n\t\ta\n</ul>\n",
                "<ul>\n <li>\n  a\n</ul>\n",
            ),
        ] {
            assert_eq!(
                fixed(&defaults(names), written).as_deref(),
                Some(expected),
                "{names:?} {written:?}"
            );
        }
    }

    #[test]
    fn a_line_break_of_spaces_stays() {
        for (br_spaces, written, expected) in [
            (2, "a    \nb   \n", "a  \nb\n"),
            (3, "a    \nb  \n", "a   \nb\n"),
            (0, "a  \nb  \n", "a  \nb\n"),
        ] {
            assert_eq!(
                fixed(
                    &calls(&[("MD009", json!({ "br_spaces": br_spaces }))]),
                    written
                )
                .as_deref(),
                Some(expected),
                "{br_spaces}"
            );
        }
    }
}
