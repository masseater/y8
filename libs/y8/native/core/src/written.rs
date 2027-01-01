use memchr::{memchr, memmem};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Edit {
    pub start: usize,
    pub end: usize,
    pub text: String,
}

pub const MARK: char = '\u{feff}';

struct LineStart {
    read: usize,
    written: usize,
}

pub struct Written<'raw> {
    raw: &'raw str,
    line_break: &'static str,
    line_starts: Vec<LineStart>,
}

impl<'raw> Written<'raw> {
    #[must_use]
    pub fn new(raw: &'raw str) -> Self {
        let mark = if raw.starts_with(MARK) {
            MARK.len_utf8()
        } else {
            0
        };
        let line_break = match memchr(b'\r', raw.as_bytes()) {
            None => "\n",
            Some(at) if memmem::find(&raw.as_bytes()[at..], b"\r\n").is_some() => "\r\n",
            Some(_) => "\r",
        };
        let first = LineStart {
            read: 0,
            written: mark,
        };
        let shifted = memmem::find_iter(raw.as_bytes(), b"\r\n").enumerate();
        let line_starts = std::iter::once(first)
            .chain(shifted.map(|(index, at)| LineStart {
                read: at - mark - index + 1,
                written: at + 2,
            }))
            .collect();
        Self {
            raw,
            line_break,
            line_starts,
        }
    }

    fn offset_of(&self, read: usize) -> usize {
        let after = self.line_starts.partition_point(|line| line.read <= read);
        let line = &self.line_starts[after - 1];
        (line.written + read - line.read).min(self.raw.len())
    }

    #[must_use]
    pub fn edit(&self, edit: &Edit) -> Edit {
        Edit {
            start: self.offset_of(edit.start),
            end: self.offset_of(edit.end),
            text: edit.text.replace('\n', self.line_break),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Edit, Written};

    fn applied(raw: &str, start: usize, end: usize, text: &str) -> String {
        let written = Written::new(raw);
        let edit = written.edit(&Edit {
            start,
            end,
            text: text.to_owned(),
        });
        let mut result = raw.to_owned();
        result.replace_range(edit.start..edit.end, &edit.text);
        result
    }

    #[test]
    fn keeps_the_line_breaks_of_the_file() {
        let read = "é1\n\n2\n";
        let at = read.find('2').expect("the last line");
        for line_break in ["\n", "\r\n", "\r"] {
            let raw = format!("\u{feff}{}", read.replace('\n', line_break));
            assert_eq!(
                applied(&raw, at, at + 1, "3\n4"),
                format!("\u{feff}{}", "é1\n\n3\n4\n".replace('\n', line_break))
            );
            assert_eq!(
                applied(&raw, at - 1, at, ""),
                format!("\u{feff}{}", "é1\n2\n".replace('\n', line_break))
            );
            assert_eq!(
                applied(&raw, read.len(), read.len(), "5\n"),
                format!("\u{feff}{}", "é1\n\n2\n5\n".replace('\n', line_break))
            );
        }
    }

    #[test]
    fn counts_line_breaks_of_two_kinds() {
        assert_eq!(applied("a\rb\r\nc\n", 4, 5, "d\n"), "a\rb\r\nd\r\n\n");
    }

    #[test]
    fn stays_inside_the_file() {
        assert_eq!(applied("---\r\na\r\n---", 10, 10, "b"), "---\r\na\r\n---b");
    }
}
