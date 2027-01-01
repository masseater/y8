use std::cell::LazyCell;
use std::collections::HashMap;

use super::blocks::{code_blocks, fence_text};
use super::common::{block_lines, lines_of};
use super::headings::rule;
use super::lists::{content_of, lists};
use super::move_block::move_block;
use y8_core::{Context, Kind, LineSet, Report, Rule, RuleMeta, Spans, Tag};

rule!(Md027, "MD027", "Multiple spaces after blockquote symbol");
rule!(Md028, "MD028", "Blank line inside blockquote");

fn verbatim_lines(ctx: &Context<'_>) -> LineSet {
    let mut lines = LineSet::new(ctx.source);
    for block in code_blocks(ctx) {
        lines.add(block.content.0, block.content.1);
    }
    for (_, node) in ctx.tree.of([Tag::HtmlBlock, Tag::MathBlock]) {
        let (first, last) = lines_of(ctx.source, node);
        lines.add(first + 1, last);
    }
    lines
}

fn blocks_by_place(ctx: &Context<'_>) -> HashMap<usize, (u32, usize)> {
    let items = lists(ctx)
        .iter()
        .flat_map(|list| &list.items)
        .map(|item| (item.marker, (item.id, content_of(item))));
    let fences = code_blocks(ctx)
        .iter()
        .filter(|block| block.fenced)
        .map(|block| {
            let fence = ctx.source.line_range(block.first).1 - fence_text(ctx, block).len();
            (fence, (block.id, fence))
        });
    items.chain(fences).collect()
}

impl Rule for Md027 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        if ctx.tree.of(Tag::BlockQuote).next().is_none() {
            return;
        }
        let include_lists = ctx.bool_option("list_items", true);
        let verbatim = verbatim_lines(ctx);
        let list_lines = (!include_lists).then(|| block_lines(ctx, Tag::List));
        let blocks = LazyCell::new(|| blocks_by_place(ctx));
        let bytes = ctx.source.text.as_bytes();
        let mut items: HashMap<u32, Vec<(usize, usize)>> = HashMap::new();
        for (id, node) in ctx.tree.of(Tag::ListItem) {
            if let Some((quote, _)) = ctx
                .tree
                .ancestors(id)
                .find(|(_, n)| matches!(n.kind, Kind::BlockQuote | Kind::ListItem))
                && matches!(ctx.tree.node(quote).kind, Kind::BlockQuote)
            {
                let last = ctx
                    .source
                    .line_of(ctx.source.last_written(node.start, node.end));
                items
                    .entry(quote)
                    .or_default()
                    .push((ctx.source.line_of(node.start) + 1, last + 1));
            }
        }
        for (quote, node) in ctx.tree.of(Tag::BlockQuote) {
            let in_items = Spans::new(items.remove(&quote).unwrap_or_default());
            let (first, last) = lines_of(ctx.source, node);
            let indent = node.start - ctx.source.line_range(first).0;
            for line in first..=last {
                if verbatim.has(line)
                    || list_lines.as_ref().is_some_and(|lines| lines.has(line))
                    || in_items.hold(line)
                {
                    continue;
                }
                let (line_start, line_end) = ctx.source.line_range(line);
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
                if !include_lists && at < line_end && is_list_marker(&ctx.source.text[at..line_end])
                {
                    continue;
                }
                let finding = report
                    .context(line, ctx.source.line(line), false, false)
                    .range(ctx.source.column_of(ws_start), at - ws_start);
                if let Some(&block) = blocks.get(&at) {
                    move_block(ctx, finding, block, (ws_start, at), "");
                } else {
                    finding.replace(ws_start, at, "").keeping_meaning();
                }
            }
        }
    }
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

impl Rule for Md028 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        for (id, quote) in ctx.tree.of(Tag::BlockQuote) {
            let next = ctx.tree.next_sibling(id);
            let Some((_, next)) = next.filter(|(_, next)| matches!(next.kind, Kind::BlockQuote))
            else {
                continue;
            };
            let last = ctx.source.last_written(quote.start, quote.end);
            for line in ctx.source.line_of(last) + 1..ctx.source.line_of(next.start) {
                if ctx.source.line(line).trim().is_empty() {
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
