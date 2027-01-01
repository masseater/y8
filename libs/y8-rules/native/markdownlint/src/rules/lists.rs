use super::common::{blank_line_above, blank_line_below, is_blank_line};
use super::headings::rule;
use super::move_block::move_block;
use crate::columns::utf16_len;
use crate::parsed::{Item, List};
use crate::rule::{Context, Finding, Report, Rule, RuleMeta};
use y8_core::{Kind, Kinds, Tag};

rule!(Md004, "MD004", "Unordered list style");
rule!(
    Md005,
    "MD005",
    "Inconsistent indentation for list items at the same level"
);
rule!(Md007, "MD007", "Unordered list indentation");
rule!(Md029, "MD029", "Ordered list item prefix");
rule!(Md030, "MD030", "Spaces after list markers");
rule!(Md032, "MD032", "Lists should be surrounded by blank lines");

fn item(ctx: &Context<'_>, id: u32) -> Item {
    let bytes = ctx.source.text.as_bytes();
    let mut marker = ctx.tree.node(id).start;
    while matches!(bytes.get(marker), Some(b' ' | b'\t' | b'\n' | b'>')) {
        marker += 1;
    }
    let mut value_end = marker;
    while bytes.get(value_end).is_some_and(u8::is_ascii_digit) {
        value_end += 1;
    }
    let marker_end = value_end + 1;
    let line = ctx.source.line_of(marker);
    let line_end = ctx.source.line_range(line).1;
    let mut space_end = marker_end;
    while space_end < line_end && matches!(bytes[space_end], b' ' | b'\t') {
        space_end += 1;
    }
    let whitespace = if space_end == marker_end || space_end == line_end {
        None
    } else if space_end - marker_end > 4 {
        Some((marker_end, marker_end + 1))
    } else {
        Some((marker_end, space_end))
    };
    Item {
        id,
        line,
        marker,
        value: (marker, value_end),
        whitespace,
        prefix_end: whitespace.map_or(marker_end, |w| w.1),
    }
}

fn last_content_line(ctx: &Context<'_>, first: usize, last: usize) -> usize {
    let mut last = last;
    while last > first && is_blank_line(ctx.masked_line(last)) {
        last -= 1;
    }
    last
}

#[must_use]
pub fn lists<'c>(ctx: &Context<'c>) -> &'c [List] {
    ctx.cache.lists.get_or_init(|| compute_lists(ctx))
}

const HOLDERS: Kinds = Kinds::of([
    Tag::List,
    Tag::ListItem,
    Tag::BlockQuote,
    Tag::FootnoteDefinition,
]);

fn compute_lists(ctx: &Context<'_>) -> Vec<List> {
    ctx.tree
        .of(Tag::List)
        .map(|(id, node)| {
            let items: Vec<Item> = ctx
                .tree
                .children(id)
                .map(|(child, _)| item(ctx, child))
                .collect();
            let first = items
                .first()
                .map_or_else(|| ctx.source.line_of(node.start), |item| item.line);
            let last = ctx
                .tree
                .descendants(id)
                .filter(|(_, node)| !HOLDERS.has(node.kind.tag()))
                .fold(
                    items.last().map_or(node.start, |item| item.marker),
                    |last, (_, node)| {
                        if node.end <= last {
                            return last;
                        }
                        last.max(ctx.last_written(node.start, node.end))
                    },
                );
            List {
                id,
                ordered: matches!(node.kind, Kind::List { ordered: true, .. }),
                first,
                last: last_content_line(ctx, first, ctx.source.line_of(last)),
                items,
            }
        })
        .collect()
}

fn column(ctx: &Context<'_>, item: &Item, offset: usize) -> usize {
    let line_start = ctx.source.line_range(item.line).0;
    utf16_len(&ctx.source.text[line_start..offset]) + 1
}

const fn style_of(marker: u8) -> &'static str {
    match marker {
        b'-' => "dash",
        b'+' => "plus",
        _ => "asterisk",
    }
}

fn marker_of(style: &str) -> &'static str {
    match style {
        "dash" => "-",
        "plus" => "+",
        _ => "*",
    }
}

#[must_use]
pub const fn content_of(item: &Item) -> usize {
    match item.whitespace {
        Some((_, end)) => end,
        None => item.prefix_end + 1,
    }
}

fn move_item(
    ctx: &Context<'_>,
    finding: &mut Finding,
    item: &Item,
    edited: (usize, usize),
    text: &str,
) {
    move_block(ctx, finding, (item.id, content_of(item)), edited, text);
}

fn reindent(ctx: &Context<'_>, finding: &mut Finding, item: &Item, expected: usize, actual: usize) {
    let start = item.marker - actual.saturating_sub(expected);
    let before_marker = &ctx.source.text.as_bytes()[start..item.marker];
    if before_marker.iter().all(|&byte| byte == b' ') {
        let added = " ".repeat(expected.saturating_sub(actual));
        move_item(ctx, finding, item, (start, item.marker), &added);
    }
}

fn widens_quote_mark(ctx: &Context<'_>, item: &Item, added: usize) -> bool {
    let start = ctx.source.line_range(item.line).0;
    let in_quote = ctx
        .tree
        .ancestors(item.id)
        .nth(1)
        .is_some_and(|(_, parent)| matches!(parent.kind, Kind::BlockQuote));
    in_quote
        && added > 0
        && ctx.source.text[start..item.marker]
            .rsplit_once('>')
            .is_some_and(|(_, spaces)| spaces.len() + added > 1)
}

fn different_style(style: &str) -> &'static str {
    match style {
        "dash" => "plus",
        "plus" => "asterisk",
        _ => "dash",
    }
}

impl Rule for Md004 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let style = ctx.str_option("style", "consistent");
        let style = if style.is_empty() {
            "consistent"
        } else {
            style
        };
        let mut expected = if ["asterisk", "consistent", "dash", "plus", "sublist"].contains(&style)
        {
            style
        } else {
            "dash"
        };
        let mut nesting_styles: Vec<Option<&'static str>> = Vec::new();
        for list in lists(ctx).iter().filter(|l| !l.ordered) {
            let nesting = ctx
                .tree
                .ancestors(list.id)
                .filter(|(_, n)| matches!(n.kind, Kind::List { .. }))
                .count();
            for item in &list.items {
                let actual = style_of(ctx.source.text.as_bytes()[item.marker]);
                if style == "sublist" {
                    if nesting_styles.len() <= nesting {
                        nesting_styles.resize(nesting + 1, None);
                    }
                    if nesting_styles[nesting].is_none() {
                        let previous = nesting.checked_sub(1).and_then(|n| nesting_styles[n]);
                        nesting_styles[nesting] = Some(if previous == Some(actual) {
                            different_style(actual)
                        } else {
                            actual
                        });
                    }
                    expected = nesting_styles[nesting].unwrap_or(actual);
                } else if expected == "consistent" {
                    expected = actual;
                }
                if let Some(finding) = report.expected(item.line, expected, actual) {
                    finding
                        .range(column(ctx, item, item.marker), 1)
                        .replace(item.marker, item.marker + 1, marker_of(expected))
                        .keeping_meaning();
                }
            }
        }
    }
}

impl Rule for Md005 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        for list in lists(ctx) {
            let Some(first) = list.items.first() else {
                continue;
            };
            let expected_indent = column(ctx, first, first.marker) - 1;
            let mut expected_end = 0;
            let mut end_matching = false;
            for item in &list.items {
                let actual_indent = column(ctx, item, item.marker) - 1;
                let range = (1, column(ctx, item, item.prefix_end) - 1);
                if !list.ordered {
                    if let Some(finding) =
                        report.expected(item.line, &expected_indent, &actual_indent)
                    {
                        finding.range(range.0, range.1);
                    }
                    continue;
                }
                let marker_length = item.value.1 - item.value.0 + 1;
                let actual_end = column(ctx, item, item.marker) + marker_length - 1;
                if expected_end == 0 {
                    expected_end = actual_end;
                }
                if expected_indent != actual_indent || end_matching {
                    if expected_end == actual_end {
                        end_matching = true;
                    } else {
                        let detail = if end_matching {
                            format!("Expected: ({expected_end}); Actual: ({actual_end})")
                        } else {
                            format!("Expected: {expected_indent}; Actual: {actual_indent}")
                        };
                        let expected = if end_matching {
                            expected_end.saturating_sub(marker_length)
                        } else {
                            expected_indent
                        };
                        let finding = report.add(item.line).detail(detail).range(range.0, range.1);
                        if !widens_quote_mark(ctx, item, expected.saturating_sub(actual_indent)) {
                            reindent(ctx, finding, item, expected, actual_indent);
                        }
                    }
                }
            }
        }
    }
}

fn block_quote_adjustment(ctx: &Context<'_>, line: usize) -> usize {
    let text = ctx.source.line(line).as_bytes();
    let mut index = 0;
    let mut end = 0;
    loop {
        while matches!(text.get(index), Some(b' ' | b'\t')) {
            index += 1;
        }
        if text.get(index) != Some(&b'>') {
            break;
        }
        index += 1;
        if matches!(text.get(index), Some(b' ' | b'\t')) {
            index += 1;
        }
        end = index;
    }
    end
}

impl Rule for Md007 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let indent = usize::try_from(ctx.uint_option("indent", 2)).unwrap_or(2);
        let start_indented = ctx.bool_option("start_indented", false);
        let start_indent =
            usize::try_from(ctx.uint_option("start_indent", indent as u64)).unwrap_or(indent);
        for list in lists(ctx).iter().filter(|l| !l.ordered) {
            let mut nesting = 0;
            let mut skip = false;
            for (_, ancestor) in ctx.tree.ancestors(list.id) {
                match ancestor.kind {
                    Kind::List { ordered: false, .. } => nesting += 1,
                    Kind::List { ordered: true, .. } => {
                        skip = true;
                        break;
                    }
                    Kind::BlockQuote => break,
                    _ => {}
                }
            }
            if skip {
                continue;
            }
            let in_footnote = ctx.tree.inside(list.id, Tag::FootnoteDefinition);
            let base = if in_footnote { 4 } else { 0 };
            let expected = base + if start_indented { start_indent } else { 0 } + nesting * indent;
            for item in &list.items {
                let actual =
                    column(ctx, item, item.marker) - 1 - block_quote_adjustment(ctx, item.line);
                if let Some(finding) = report.expected(item.line, &expected, &actual) {
                    finding.range(1, column(ctx, item, item.prefix_end) - 1);
                    reindent(ctx, finding, item, expected, actual);
                }
            }
        }
    }
}

impl Rule for Md029 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let style = ctx
            .option("style")
            .and_then(serde_json::Value::as_str)
            .unwrap_or("");
        for list in lists(ctx).iter().filter(|l| l.ordered) {
            let value = |item: &Item| &ctx.source.text[item.value.0..item.value.1];
            let number = |item: &Item| value(item).parse::<u64>().unwrap_or(0);
            let end = |item: &Item| column(ctx, item, item.prefix_end);
            let right_aligned = list
                .items
                .iter()
                .all(|item| end(item) == end(&list.items[0]));
            let zero_prefixed = list.items.len() > 1 && value(&list.items[0]).starts_with('0');
            let mut expected = 1u64;
            let mut incrementing = false;
            if list.items.len() > 1 {
                let first = number(&list.items[0]);
                if number(&list.items[1]) != 1 || first == 0 {
                    incrementing = true;
                    if first == 0 {
                        expected = 0;
                    }
                }
            }
            let list_style = match style {
                "one" | "ordered" | "zero" => style,
                _ if incrementing => "ordered",
                _ => "one",
            };
            match list_style {
                "zero" => expected = 0,
                "one" => expected = 1,
                _ => {}
            }
            let example = match list_style {
                "one" => "1/1/1",
                "zero" => "0/0/0",
                _ => "1/2/3",
            };
            for item in &list.items {
                let actual = number(item);
                if expected != actual {
                    let width = if right_aligned { value(item).len() } else { 0 };
                    let text = if zero_prefixed {
                        format!("{expected:0>width$}")
                    } else {
                        format!("{expected:>width$}")
                    };
                    let finding = report
                        .add(item.line)
                        .detail(format!(
                            "Expected: {expected}; Actual: {actual}; Style: {example}"
                        ))
                        .range(
                            column(ctx, item, item.marker),
                            column(ctx, item, item.prefix_end) - column(ctx, item, item.marker),
                        );
                    move_item(ctx, finding, item, item.value, &text);
                }
                if list_style == "ordered" {
                    expected += 1;
                }
            }
        }
    }
}

impl Rule for Md030 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let ul_single = ctx.uint_option("ul_single", 1);
        let ol_single = ctx.uint_option("ol_single", 1);
        let ul_multi = ctx.uint_option("ul_multi", 1);
        let ol_multi = ctx.uint_option("ol_multi", 1);
        for list in lists(ctx) {
            let single = list.last - list.first + 1 == list.items.len();
            let expected = match (list.ordered, single) {
                (true, true) => ol_single,
                (true, false) => ol_multi,
                (false, true) => ul_single,
                (false, false) => ul_multi,
            };
            for item in &list.items {
                let Some((start, end)) = item.whitespace else {
                    continue;
                };
                let actual = (end - start) as u64;
                if let Some(finding) = report.expected(item.line, &expected, &actual) {
                    finding.range(
                        column(ctx, item, item.marker),
                        column(ctx, item, item.prefix_end) - column(ctx, item, item.marker),
                    );
                    let gap = " ".repeat(usize::try_from(expected).unwrap_or(1));
                    move_item(ctx, finding, item, (start, end), &gap);
                }
            }
        }
    }
}

impl Rule for Md032 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        for list in lists(ctx) {
            if ctx.tree.inside(list.id, Tag::List) {
                continue;
            }
            blank_line_above(ctx, report, list.first);
            blank_line_below(ctx, report, list.last);
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::apply_fixes::{defaults, fixed, found};

    #[test]
    fn a_fix_moves_an_item_with_all_that_stands_in_it() {
        for (names, written, expected) in [
            (
                &["MD007"][..],
                "- a\n    - b\n\n        more of b\n",
                "- a\n  - b\n\n      more of b\n",
            ),
            (
                &["MD007"],
                "- a\n    - b\n\n      ```sh\n        x\n      ```\n",
                "- a\n  - b\n\n    ```sh\n      x\n    ```\n",
            ),
            (
                &["MD007"],
                "> - a\n>     - b\n>       > c\n>\n>       d\n",
                "> - a\n>   - b\n>     > c\n>\n>     d\n",
            ),
            (
                &["MD007"],
                "- a\n    - b\n        - c\n          lazy\n  d\n",
                "- a\n  - b\n    - c\n      lazy\n  d\n",
            ),
            (
                &["MD030"],
                "1.  a\n\n        code\n",
                "1. a\n\n       code\n",
            ),
            (
                &["MD030"],
                "1.  a\n\n    ```go\n    {\n    \tb\n    }\n    ```\n",
                "1. a\n\n   ```go\n   {\n   \tb\n   }\n   ```\n",
            ),
            (
                &["MD030"],
                "*   a\n\n    *   b\n\n        ```sh\n        x\n        ```\n",
                "* a\n\n  * b\n\n    ```sh\n    x\n    ```\n",
            ),
            (
                &["MD007", "MD030"],
                "*   a\n    *   b\n        *   c\n\n*   d\n",
                "* a\n  * b\n    * c\n\n* d\n",
            ),
            (&["MD029"], "9. a\n10. b\n\n    c\n", "1. a\n2. b\n\n   c\n"),
            (
                &["MD005"],
                "1. a\n  2. b\n\n     c\n",
                "1. a\n2. b\n\n   c\n",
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
    fn a_tab_after_a_marker_is_read_as_spaces() {
        let found = found(&defaults(&["MD007"]), ">\t- a\n");
        assert!(found[0].is_empty(), "{found:?}");
    }
}
