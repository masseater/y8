use memchr::memmem;
use vpa_lintframe::languages::markdown::{Kinds, Node, Source, Tag};

use super::Facts;
use super::comments::without_comments;

const NEAR: usize = 8;

pub struct LineCursor<'a> {
    source: &'a Source,
    line: usize,
}

impl<'a> LineCursor<'a> {
    pub const fn new(source: &'a Source) -> Self {
        Self { source, line: 0 }
    }

    pub fn line_of(&mut self, offset: usize) -> usize {
        let starts = &self.source.line_starts;
        let is_past = |line: usize| starts.get(line + 1).is_none_or(|&next| offset < next);
        self.line = if starts[self.line] <= offset {
            (self.line..self.line + NEAR)
                .find(|&line| is_past(line))
                .unwrap_or_else(|| self.source.line_of(offset))
        } else {
            self.source.line_of(offset)
        };
        self.line
    }
}

pub struct LineSet(Vec<bool>);

impl LineSet {
    fn of(count: usize) -> Self {
        Self(vec![false; count])
    }

    fn set(&mut self, first: usize, last: usize, value: bool) {
        for line in self.0.iter_mut().take(last + 1).skip(first) {
            *line = value;
        }
    }

    pub fn add(&mut self, first: usize, last: usize) {
        self.set(first, last, true);
    }

    pub fn remove(&mut self, first: usize, last: usize) {
        self.set(first, last, false);
    }

    pub fn has(&self, line: usize) -> bool {
        self.0.get(line).is_some_and(|&line| line)
    }
}

const IGNORED_BLOCKS: Kinds = Tag::set([Tag::CodeBlock, Tag::HtmlBlock, Tag::MathBlock]);

fn shows_something(text: &str) -> bool {
    text.chars().any(|c| c != '>' && !c.is_whitespace())
}

pub fn is_blank_line(line: &str) -> bool {
    !shows_something(line)
        || memmem::find(line.as_bytes(), b"--").is_some()
            && !shows_something(&without_comments(line))
}

impl Facts<'_> {
    pub fn no_lines(&self) -> LineSet {
        LineSet::of(self.source.line_count())
    }

    pub fn last_written(&self, start: usize, end: usize) -> usize {
        start
            + self.source.text[start..end]
                .trim_end()
                .len()
                .saturating_sub(1)
    }

    pub fn last_before_breaks(&self, node: &Node) -> usize {
        let written = self.source.text[node.start..node.end].trim_end_matches('\n');
        node.start + written.len().saturating_sub(1)
    }

    pub fn lines_of(&self, node: &Node) -> (usize, usize) {
        let first = self.source.line_of(node.start);
        if node.end <= self.source.line_range(first).1 {
            (first, first)
        } else {
            (first, self.source.line_of(self.last_before_breaks(node)))
        }
    }

    pub fn block_lines(&self, kinds: impl Into<Kinds>) -> LineSet {
        let mut lines = self.no_lines();
        let mut cursor = LineCursor::new(self.source);
        let mut added = 0..0;
        for (_, node) in self.tree.of(kinds) {
            if added.start <= node.start && node.end <= added.end {
                continue;
            }
            let last = self.last_before_breaks(node);
            lines.add(cursor.line_of(node.start), cursor.line_of(last));
            added = node.start..last + 1;
        }
        lines
    }

    pub fn is_blank_at(&self, line: usize) -> bool {
        line >= self.source.line_count()
            || is_blank_line(self.masked_line(line))
            || is_blank_line(self.source.line(line))
    }

    pub fn ignored_lines(&self) -> &LineSet {
        self.ignored_lines
            .get_or_init(|| self.block_lines(IGNORED_BLOCKS))
    }
}

#[cfg(test)]
mod tests {
    use vpa_lintframe::languages::markdown::Document;

    use super::{LineCursor, LineSet};

    #[test]
    fn a_cursor_finds_the_same_lines_as_a_search() {
        let source = Document::parse(&"a\n\nbb\n".repeat(20)).source;
        let offsets = (0..=source.text.len()).chain((0..=source.text.len()).rev().step_by(7));
        let mut cursor = LineCursor::new(&source);
        for offset in offsets {
            assert_eq!(cursor.line_of(offset), source.line_of(offset), "{offset}");
        }
    }

    #[test]
    fn a_set_holds_the_lines_of_its_ranges() {
        let mut lines = LineSet::of(5);
        lines.add(1, 3);
        lines.add(3, 2);
        lines.remove(2, 2);
        lines.add(4, 9);
        let held: Vec<usize> = (0..12).filter(|&line| lines.has(line)).collect();
        assert_eq!(held, [1, 3, 4]);
    }
}
