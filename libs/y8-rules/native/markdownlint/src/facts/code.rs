use std::collections::{HashMap, VecDeque};

use memchr::memchr;
use y8_core::{Kind, Kinds, Node, Tag};

use super::{Facts, LineSet, Spans};

pub struct CodeBlock<'a> {
    pub id: u32,
    pub node: &'a Node,
    pub fenced: bool,
    pub first: usize,
    pub last: usize,
    pub content: (usize, usize),
}

pub struct CodeSpan {
    pub written: (usize, usize),
    pub content: (usize, usize),
}

impl CodeSpan {
    pub fn read(text: &str, node: &Node) -> Self {
        let whole = &text[node.start..node.end];
        let ticks = whole.len() - whole.trim_start_matches('`').len();
        let (start, end) = (node.start + ticks, node.end - ticks);
        let inside = &text[start..end];
        let is_space = |c: char| matches!(c, ' ' | '\n');
        let is_padded = inside.starts_with(is_space)
            && inside.ends_with(is_space)
            && !inside.chars().all(is_space);
        let padding = usize::from(is_padded);
        Self {
            written: (start, end),
            content: (start + padding, end - padding),
        }
    }

    pub fn is_padded(&self) -> bool {
        self.written != self.content
    }
}

#[derive(Default)]
pub struct InlineSpans {
    pub verbatim: Spans,
    pub math: Spans,
}

fn code_indented_lines(facts: &Facts<'_>, start: usize, end: usize) -> (usize, usize) {
    let first = facts.source.line_of(start);
    let mut last = facts.source.line_of(end.saturating_sub(1).max(start));
    while last > first && facts.source.line(last).trim().is_empty() {
        last -= 1;
    }
    (first, last)
}

fn fence_closed(facts: &Facts<'_>, id: u32, last: usize) -> bool {
    let start = facts.tree.node(id).start;
    let open_line = facts.source.line_of(start);
    if last == open_line {
        return false;
    }
    let opener = facts.source.text[start..].trim_start();
    let fence_char = opener.chars().next().unwrap_or('`');
    let fence_len = opener.len() - opener.trim_start_matches(fence_char).len();
    let closing = facts.content_start(id, last)..facts.source.line_range(last).1;
    let trimmed = facts.source.text[closing].trim();
    trimmed.len() >= fence_len && trimmed.chars().all(|c| c == fence_char)
}

fn read_code_blocks<'a>(facts: &Facts<'a>) -> Vec<CodeBlock<'a>> {
    facts
        .tree
        .of(Tag::CodeBlock)
        .filter_map(|(id, node)| match node.kind {
            Kind::CodeBlock { fenced: true, .. } => {
                let (first, last) = facts.lines_of(node);
                let closed = fence_closed(facts, id, last);
                let content_last = if closed { last.saturating_sub(1) } else { last };
                Some(CodeBlock {
                    id,
                    node,
                    fenced: true,
                    first,
                    last,
                    content: (first + 1, content_last),
                })
            }
            Kind::CodeBlock { fenced: false, .. } => {
                let (first, last) = code_indented_lines(facts, node.start, node.end);
                Some(CodeBlock {
                    id,
                    node,
                    fenced: false,
                    first,
                    last,
                    content: (first, last),
                })
            }
            _ => None,
        })
        .collect()
}

pub fn backticks(bytes: &[u8], from: usize, length: usize) -> Option<(usize, usize)> {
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

pub fn code_spans(text: &str) -> impl Iterator<Item = (usize, usize)> {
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

fn read_inline_spans(facts: &Facts<'_>) -> InlineSpans {
    let bytes = facts.source.text.as_bytes();
    let mut verbatim: Vec<(usize, usize)> = facts
        .tree
        .of([Tag::Code, Tag::Math])
        .map(|(_, node)| (node.start, node.end))
        .collect();
    let mut math = Vec::new();
    if memchr(b'$', bytes).is_some() {
        math.extend(verbatim.iter().filter(|span| bytes[span.0] == b'$'));
        let read = Spans::new(verbatim.clone());
        for text in texts(facts) {
            pair_dollars(&dollar_runs(bytes, text, &read), &mut math);
        }
        verbatim.extend_from_slice(&math);
    }
    InlineSpans {
        verbatim: Spans::new(verbatim),
        math: Spans::new(math),
    }
}

const BLOCKS: Kinds = Kinds::of([
    Tag::Paragraph,
    Tag::Heading,
    Tag::BlockQuote,
    Tag::CodeBlock,
    Tag::HtmlBlock,
    Tag::List,
    Tag::ThematicBreak,
    Tag::Table,
    Tag::MathBlock,
    Tag::FootnoteDefinition,
]);

fn texts(facts: &Facts<'_>) -> Vec<(usize, usize)> {
    let mut texts: Vec<(usize, usize)> = facts
        .tree
        .of([Tag::Paragraph, Tag::Heading, Tag::TableCell])
        .map(|(_, leaf)| (leaf.start, leaf.end))
        .collect();
    for (item, _) in facts.tree.of(Tag::ListItem) {
        let mut is_open = false;
        for (_, child) in facts.tree.children(item) {
            let is_inline = !BLOCKS.has(child.kind.tag());
            match texts.last_mut().filter(|_| is_open && is_inline) {
                Some(text) => text.1 = child.end,
                None if is_inline => texts.push((child.start, child.end)),
                None => {}
            }
            is_open = is_inline;
        }
    }
    texts
}

struct DollarRun {
    start: usize,
    end: usize,
    is_escaped: bool,
}

impl DollarRun {
    fn opening(&self) -> (usize, usize) {
        let start = self.start + usize::from(self.is_escaped);
        (start, self.end - start)
    }
}

fn dollar_runs(bytes: &[u8], (from, end): (usize, usize), read: &Spans) -> Vec<DollarRun> {
    let mut runs = Vec::new();
    let mut at = from;
    while let Some(found) = bytes.get(at..end).and_then(|rest| memchr(b'$', rest)) {
        let start = at + found;
        if let Some(end) = read.end_of(start) {
            at = end;
            continue;
        }
        let run = bytes[start..end].iter();
        let before = bytes[from..start].iter().rev();
        at = start + run.take_while(|&&byte| byte == b'$').count();
        runs.push(DollarRun {
            start,
            end: at,
            is_escaped: before.take_while(|&&byte| byte == b'\\').count() % 2 == 1,
        });
    }
    runs
}

fn pair_dollars(runs: &[DollarRun], spans: &mut Vec<(usize, usize)>) {
    let mut places: HashMap<usize, VecDeque<usize>> = HashMap::new();
    for (place, run) in runs.iter().enumerate() {
        let of_length = places.entry(run.end - run.start).or_default();
        of_length.push_back(place);
    }
    let mut next = 0;
    while let Some(run) = runs.get(next) {
        let (start, length) = run.opening();
        let close = places.get_mut(&length).and_then(|places| {
            while places.front().is_some_and(|&place| place <= next) {
                places.pop_front();
            }
            places.pop_front()
        });
        if let Some(close) = close.filter(|_| length > 0) {
            spans.push((start, runs[close].end));
            next = close;
        }
        next += 1;
    }
}

impl<'doc> Facts<'doc> {
    pub fn code_blocks(&self) -> &[CodeBlock<'doc>] {
        self.code_blocks.get_or_init(|| read_code_blocks(self))
    }

    pub fn code_lines(&self) -> &LineSet {
        self.code_lines
            .get_or_init(|| self.block_lines(Tag::CodeBlock))
    }

    fn inline_spans(&self) -> &InlineSpans {
        self.inline_spans.get_or_init(|| read_inline_spans(self))
    }

    pub fn verbatim(&self) -> &Spans {
        &self.inline_spans().verbatim
    }

    pub fn math(&self) -> &Spans {
        &self.inline_spans().math
    }

    pub fn fence_text(&self, block: &CodeBlock<'_>) -> &str {
        let (_, end) = self.source.line_range(block.first);
        let start = self.source.text[block.node.start..end]
            .find(['`', '~'])
            .map_or(block.node.start, |p| block.node.start + p);
        &self.source.text[start..end]
    }
}

#[cfg(test)]
mod tests {
    use crate::apply_fixes::{defaults, found};

    #[test]
    fn what_stands_between_two_dollar_signs_is_read_as_markdownlint_reads_it() {
        for (name, inside) in [
            ("MD033", "<b>"),
            ("MD034", "http://a.b"),
            ("MD052", "[a][b]"),
        ] {
            for (written, findings) in [
                (format!("$ {inside} $\n"), 0),
                (format!("- $ {inside} $\n- a\n"), 0),
                (format!("$ {inside} \\$\n"), 0),
                (format!("\\$ {inside} $\n"), 1),
                (format!("\\\\$ {inside} $\n"), 0),
                (format!("$ {inside} $$\n"), 1),
                (format!("$ a $ {inside} $\n"), 1),
            ] {
                let found = found(&defaults(&[name]), &written);
                assert_eq!(found[0].len(), findings, "{name} {written:?}");
            }
        }
    }
}
