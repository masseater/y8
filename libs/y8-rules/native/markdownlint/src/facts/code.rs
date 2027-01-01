use memchr::memchr;
use y8_core::{Kind, Node, Tag, after_quotes};

use super::{Facts, LineSet, Spans};

pub struct CodeBlock<'a> {
    pub id: u32,
    pub node: &'a Node,
    pub fenced: bool,
    pub first: usize,
    pub last: usize,
    pub content: (usize, usize),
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

fn fence_closed(facts: &Facts<'_>, start: usize, last: usize) -> bool {
    let open_line = facts.source.line_of(start);
    if last == open_line {
        return false;
    }
    let opener = facts.source.text[start..].trim_start();
    let fence_char = opener.chars().next().unwrap_or('`');
    let fence_len = opener.len() - opener.trim_start_matches(fence_char).len();
    let closing = facts.source.line(last);
    let trimmed = after_quotes(closing).trim_end();
    trimmed.len() >= fence_len && trimmed.chars().all(|c| c == fence_char)
}

fn read_code_blocks<'a>(facts: &Facts<'a>) -> Vec<CodeBlock<'a>> {
    facts
        .tree
        .of(Tag::CodeBlock)
        .filter_map(|(id, node)| match node.kind {
            Kind::CodeBlock { fenced: true, .. } => {
                let (first, last) = facts.lines_of(node);
                let closed = fence_closed(facts, node.start, last);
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
        for (_, leaf) in facts
            .tree
            .of([Tag::Paragraph, Tag::Heading, Tag::TableCell])
        {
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
