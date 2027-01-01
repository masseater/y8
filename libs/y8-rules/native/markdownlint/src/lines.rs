use y8_core::Source;

const NEAR: usize = 8;

pub struct LineCursor<'a> {
    source: &'a Source,
    line: usize,
}

impl<'a> LineCursor<'a> {
    #[must_use]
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
    #[must_use]
    pub fn new(source: &Source) -> Self {
        Self(vec![false; source.line_count()])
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

    #[must_use]
    pub fn has(&self, line: usize) -> bool {
        self.0.get(line).is_some_and(|&line| line)
    }
}

#[cfg(test)]
mod tests {
    use y8_core::Document;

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
        let mut lines = LineSet::new(&Document::parse("a\nb\nc\nd\n").source);
        lines.add(1, 3);
        lines.add(3, 2);
        lines.remove(2, 2);
        lines.add(4, 9);
        let held: Vec<usize> = (0..12).filter(|&line| lines.has(line)).collect();
        assert_eq!(held, [1, 3, 4]);
    }
}
