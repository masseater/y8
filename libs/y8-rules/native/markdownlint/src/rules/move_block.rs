use super::common::lines_of;
use crate::rule::{Context, Finding};
use y8_core::Kind;

const TAB: char = '\t';

fn offset_after_quotes(line: &str, quotes: usize) -> Option<usize> {
    let mut at = 0;
    for _ in 0..quotes {
        let rest = line[at..].trim_start_matches(' ').strip_prefix('>')?;
        at = line.len() - rest.strip_prefix(' ').unwrap_or(rest).len();
    }
    Some(at)
}

fn first_column(before_content: &str) -> usize {
    before_content.rfind('>').map_or(0, |quote| {
        let after = quote + 1;
        after + usize::from(before_content[after..].starts_with(' '))
    })
}

fn is_indented_with_tab(line: &str) -> bool {
    let text = line.trim_start_matches(|c: char| " \t>-+*.)".contains(c) || c.is_ascii_digit());
    line[..line.len() - text.len()].contains(TAB)
}

fn is_in_fence(ctx: &Context<'_>, id: u32, line: usize, column: usize) -> bool {
    ctx.tree
        .descendants(id)
        .chain([(id, ctx.tree.node(id))])
        .filter(|(_, node)| matches!(node.kind, Kind::CodeBlock { fenced: true, .. }))
        .any(|(_, fence)| {
            let (opening, last) = lines_of(ctx.source, fence);
            opening < line && line <= last && ctx.column_of(fence.start) <= column + 1
        })
}

pub fn move_block(
    ctx: &Context<'_>,
    finding: &mut Finding,
    (id, content): (u32, usize),
    (start, end): (usize, usize),
    text: &str,
) {
    let source = ctx.source;
    let (first, last) = lines_of(source, ctx.tree.node(id));
    if is_indented_with_tab(source.line(first)) {
        return;
    }
    let quotes = ctx
        .tree
        .ancestors(id)
        .filter(|(_, node)| matches!(node.kind, Kind::BlockQuote))
        .count();
    let (first_start, _) = source.line_range(first);
    let before_content = &source.text[first_start..content.min(source.text.len())];
    let indent = content - first_start - first_column(before_content);
    let shift = |spaces: usize| (spaces + text.len()).saturating_sub(end - start);
    let mut moved = text.to_owned();
    let mut at = end;
    for line in first + 1..=last {
        let written = source.line(line);
        let Some(after) = offset_after_quotes(written, quotes) else {
            continue;
        };
        let inside = written[after..].trim_start_matches(' ');
        let spaces = written.len() - after - inside.len();
        let is_code = inside.starts_with(TAB) && is_in_fence(ctx, id, line, after + spaces);
        if is_indented_with_tab(inside) && !is_code {
            return;
        }
        if inside.is_empty() || spaces < indent || shift(spaces) == spaces {
            continue;
        }
        let place = source.line_range(line).0 + after;
        moved.push_str(&source.text[at..place]);
        moved.push_str(&" ".repeat(shift(spaces)));
        at = place + spaces;
    }
    finding.replace(start, at, moved).keeping_meaning();
}
