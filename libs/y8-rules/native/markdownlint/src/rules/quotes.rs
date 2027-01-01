use std::cell::LazyCell;
use std::collections::HashMap;

use y8_core::{Kind, Tag};

use super::move_block::move_block;
use crate::facts::{Facts, LineSet, Spans};
use crate::rule::{Options, Report, Rule, RuleMeta, rule};

rule!(Md027, "MD027", "Multiple spaces after blockquote symbol");

rule!(Md028, "MD028", "Blank line inside blockquote");

pub const RULES: &[&dyn Rule] = &[&Md027, &Md028];

fn verbatim_lines(facts: &Facts<'_>) -> LineSet {
    let mut lines = facts.no_lines();
    for block in facts.code_blocks() {
        lines.add(block.content.0, block.content.1);
    }
    for (_, node) in facts.tree.of([Tag::HtmlBlock, Tag::MathBlock]) {
        let (first, last) = facts.lines_of(node);
        lines.add(first + 1, last);
    }
    lines
}

fn blocks_by_place(facts: &Facts<'_>) -> HashMap<usize, (u32, usize)> {
    let items = facts
        .lists()
        .iter()
        .flat_map(|list| &list.items)
        .map(|item| (item.marker, (item.id, item.content())));
    let fences = facts
        .code_blocks()
        .iter()
        .filter(|block| block.fenced)
        .map(|block| {
            let fence = facts.source.line_range(block.first).1 - facts.fence_text(block).len();
            (fence, (block.id, fence))
        });
    items.chain(fences).collect()
}

fn is_list_marker(text: &str) -> bool {
    let digits = text.len() - text.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    let rest = &text[digits..];
    let marker = if digits > 0 {
        rest.starts_with(['.', ')'])
    } else {
        rest.starts_with(['-', '+', '*'])
    };
    marker && rest[1..].chars().next().is_none_or(char::is_whitespace)
}

impl Rule for Md027 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        if facts.tree.of(Tag::BlockQuote).next().is_none() {
            return;
        }
        let include_lists = options.bool("list_items", true);
        let verbatim = verbatim_lines(facts);
        let list_lines = (!include_lists).then(|| facts.block_lines(Tag::List));
        let blocks = LazyCell::new(|| blocks_by_place(facts));
        let bytes = facts.source.text.as_bytes();
        let mut items: HashMap<u32, Vec<(usize, usize)>> = HashMap::new();
        for (id, node) in facts.tree.of(Tag::ListItem) {
            if let Some((quote, _)) = facts
                .tree
                .ancestors(id)
                .find(|(_, n)| matches!(n.kind, Kind::BlockQuote | Kind::ListItem))
                && matches!(facts.tree.node(quote).kind, Kind::BlockQuote)
            {
                let last = facts
                    .source
                    .line_of(facts.last_written(node.start, node.end));
                items
                    .entry(quote)
                    .or_default()
                    .push((facts.source.line_of(node.start) + 1, last + 1));
            }
        }
        for (quote, node) in facts.tree.of(Tag::BlockQuote) {
            let in_items = Spans::new(items.remove(&quote).unwrap_or_default());
            let (first, last) = facts.lines_of(node);
            let indent = node.start - facts.source.line_range(first).0;
            for line in first..=last {
                if verbatim.has(line)
                    || list_lines.as_ref().is_some_and(|lines| lines.has(line))
                    || in_items.hold(line)
                {
                    continue;
                }
                let (line_start, line_end) = facts.source.line_range(line);
                let mut at = line_start + indent.min(line_end - line_start);
                let mut skipped = 0;
                while at < line_end
                    && bytes[at] != b'>'
                    && matches!(bytes[at], b' ' | b'\t')
                    && skipped < 3
                {
                    at += 1;
                    skipped += 1;
                }
                if at >= line_end || bytes[at] != b'>' {
                    continue;
                }
                at += 1;
                if at < line_end && matches!(bytes[at], b' ' | b'\t') {
                    at += 1;
                }
                let ws_start = at;
                while at < line_end && matches!(bytes[at], b' ' | b'\t') {
                    at += 1;
                }
                if at == ws_start {
                    continue;
                }
                if !include_lists
                    && at < line_end
                    && is_list_marker(&facts.source.text[at..line_end])
                {
                    continue;
                }
                let finding = report
                    .context(line, facts.source.line(line), false, false)
                    .range(facts.column_of(ws_start), at - ws_start);
                if let Some(&block) = blocks.get(&at) {
                    move_block(facts, finding, block, (ws_start, at), "");
                } else {
                    finding.replace(ws_start, at, "").keeping_meaning();
                }
            }
        }
    }
}

impl Rule for Md028 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for (id, quote) in facts.tree.of(Tag::BlockQuote) {
            let next = facts.tree.next_sibling(id);
            let Some((_, next)) = next.filter(|(_, next)| matches!(next.kind, Kind::BlockQuote))
            else {
                continue;
            };
            let last = facts.last_written(quote.start, quote.end);
            for line in facts.source.line_of(last) + 1..facts.source.line_of(next.start) {
                if facts.source.line(line).trim().is_empty() {
                    report.add(line);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::apply_fixes::{defaults, fixed};

    #[test]
    fn a_fix_moves_an_indented_block_with_all_its_lines() {
        for (written, expected) in [
            (">  - a\n>\n>        code\n", "> - a\n>\n>       code\n"),
            (
                ">  ```\n>    a\n> b\n>  ```\n",
                "> ```\n>   a\n> b\n> ```\n",
            ),
        ] {
            assert_eq!(
                fixed(&defaults(&["MD027"]), written).as_deref(),
                Some(expected),
                "{written:?}"
            );
        }
    }
}
