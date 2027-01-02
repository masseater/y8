use vpa_lintframe::languages::markdown::Kind;

use crate::facts::Facts;
use crate::rule::Finding;

fn is_indented_with_tab(line: &str) -> bool {
    let text = line.trim_start_matches(|c: char| " \t>-+*.)".contains(c) || c.is_ascii_digit());
    line[..line.len() - text.len()].contains('\t')
}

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
    let inside = |line: usize| facts.inside_quotes(id, line);
    let indent = content - inside(first).unwrap_or(content);
    let shift = |spaces: usize| (spaces + text.len()).saturating_sub(end - start);
    let mut moved = text.to_owned();
    let mut at = end;
    for line in first + 1..=last {
        let Some(after) = inside(line) else {
            continue;
        };
        let (line_start, line_end) = source.line_range(line);
        let after = after - line_start;
        let written = &source.text[line_start..line_end];
        if written[..after].ends_with('\t') {
            return;
        }
        let inside = written[after..].trim_start_matches(' ');
        let spaces = written.len() - after - inside.len();
        let is_code = inside.starts_with('\t') && is_in_fence(facts, id, line, after + spaces);
        if is_indented_with_tab(inside) && !is_code {
            return;
        }
        if inside.is_empty() || spaces < indent || shift(spaces) == spaces {
            continue;
        }
        let place = line_start + after;
        moved.push_str(&source.text[at..place]);
        moved.push_str(&" ".repeat(shift(spaces)));
        at = place + spaces;
    }
    finding.replace(start, at, moved).keeping_meaning();
}
