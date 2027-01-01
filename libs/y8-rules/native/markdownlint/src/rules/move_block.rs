use y8_core::Kind;

use crate::facts::{Facts, first_column, is_indented_with_tab, offset_after_quotes};
use crate::rule::Finding;

fn is_in_fence(facts: &Facts<'_>, id: u32, line: usize, column: usize) -> bool {
    facts
        .tree
        .descendants(id)
        .chain([(id, facts.tree.node(id))])
        .filter(|(_, node)| matches!(node.kind, Kind::CodeBlock { fenced: true, .. }))
        .any(|(_, fence)| {
            let (opening, last) = facts.lines_of(fence);
            opening < line && line <= last && facts.column_of(fence.start) <= column + 1
        })
}

pub fn move_block(
    facts: &Facts<'_>,
    finding: &mut Finding,
    (id, content): (u32, usize),
    (start, end): (usize, usize),
    text: &str,
) {
    let source = facts.source;
    let (first, last) = facts.lines_of(facts.tree.node(id));
    if is_indented_with_tab(source.line(first)) {
        return;
    }
    let quotes = facts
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
        let is_code = inside.starts_with('\t') && is_in_fence(facts, id, line, after + spaces);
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
