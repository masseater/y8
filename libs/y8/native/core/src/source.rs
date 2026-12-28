use std::cell::OnceCell;

use memchr::memchr_iter;
use memchr::memmem;

pub struct Source {
    pub text: String,
    pub line_starts: Vec<usize>,
    pub yaml: Option<(usize, usize)>,
    pub body_start: usize,
    pub body_line: usize,
    sanitized: OnceCell<Option<String>>,
}

impl Source {
    #[must_use]
    pub fn new(raw: &str) -> Self {
        let without_bom = raw.strip_prefix('\u{feff}').unwrap_or(raw);
        let mut text = normalize_newlines(without_bom);
        let (yaml, mut body_start) = front_matter(&text);
        if body_start > 0 && body_start == text.len() && !text.ends_with('\n') {
            text.push('\n');
            body_start = text.len();
        }
        let mut line_starts = vec![0];
        line_starts.extend(memchr_iter(b'\n', text.as_bytes()).map(|at| at + 1));
        let body_line = line_starts.partition_point(|&start| start < body_start);
        let body_line = if body_start == 0 { 0 } else { body_line };
        Self {
            text,
            line_starts,
            yaml,
            body_start,
            body_line,
            sanitized: OnceCell::new(),
        }
    }

    #[must_use]
    pub const fn line_count(&self) -> usize {
        self.line_starts.len()
    }

    #[must_use]
    pub fn line_range(&self, index: usize) -> (usize, usize) {
        let start = self.line_starts[index];
        let end = self
            .line_starts
            .get(index + 1)
            .map_or(self.text.len(), |next| next - 1);
        (start, end)
    }

    #[must_use]
    pub fn line(&self, index: usize) -> &str {
        let (start, end) = self.line_range(index);
        &self.text[start..end]
    }

    #[must_use]
    pub fn sanitized(&self) -> &str {
        self.sanitized
            .get_or_init(|| {
                let (front_matter, body) = self.text.split_at(self.body_start);
                memmem::find(body.as_bytes(), COMMENT_BEGIN.as_bytes())
                    .map(|_| format!("{front_matter}{}", clear_html_comment_text(body)))
            })
            .as_deref()
            .unwrap_or(&self.text)
    }

    #[must_use]
    pub fn sanitized_line(&self, index: usize) -> &str {
        let (start, end) = self.line_range(index);
        &self.sanitized()[start..end]
    }

    #[must_use]
    pub fn line_of(&self, offset: usize) -> usize {
        self.line_starts.partition_point(|&start| start <= offset) - 1
    }

    #[must_use]
    pub fn column_of(&self, offset: usize) -> usize {
        let line = self.line_of(offset);
        utf16_len(&self.text[self.line_starts[line]..offset]) + 1
    }

    #[must_use]
    pub fn last_written(&self, start: usize, end: usize) -> usize {
        start + self.text[start..end].trim_end().len().saturating_sub(1)
    }

    #[must_use]
    pub const fn body_lines(&self) -> std::ops::Range<usize> {
        self.body_line..self.line_count()
    }
}

const COUNTED_IN_A_BYTE: usize = 128;

#[must_use]
pub fn utf16_len(text: &str) -> usize {
    let units = |byte: &u8| u8::from(byte & 0xC0 != 0x80) + u8::from(*byte >= 0xF0);
    text.as_bytes()
        .chunks(COUNTED_IN_A_BYTE)
        .map(|bytes| usize::from(bytes.iter().map(units).sum::<u8>()))
        .sum()
}

#[must_use]
pub fn after_quotes(line: &str) -> &str {
    line.trim_start_matches([' ', '\t', '>'])
}

const fn ends_line(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

fn after_closing(text: &str, from: usize) -> Option<usize> {
    let rest = &text[from..];
    let space = &rest[..rest.len() - rest.trim_start().len()];
    if space.len() == rest.len() {
        Some(text.len())
    } else {
        space.rfind('\n').map(|at| from + at + 1)
    }
}

fn front_matter(text: &str) -> (Option<(usize, usize)>, usize) {
    let (opening, closings): (&str, &[&str]) = match text.as_bytes() {
        [b'-', b'-', b'-', ..] => ("---", &["---"]),
        [b'+', b'+', b'+', ..] => ("+++", &["+++", "..."]),
        [b'{', ..] => ("{", &["}"]),
        _ => return (None, 0),
    };
    let rest =
        text[opening.len()..].trim_start_matches(|c: char| c.is_whitespace() && !ends_line(c));
    if !rest.starts_with('\n') {
        return (None, 0);
    }
    let first = text.len() - rest.len() + 1;
    memchr_iter(b'\n', rest.as_bytes())
        .map(|at| first + at)
        .find_map(|line| {
            let closing = closings
                .iter()
                .find(|closing| text[line..].starts_with(**closing))?;
            let end = after_closing(text, line + closing.len())?;
            Some((
                (opening == "---").then(|| (first, first.max(line - 1))),
                end,
            ))
        })
        .unwrap_or((None, 0))
}

fn normalize_newlines(text: &str) -> String {
    if text.contains('\r') {
        text.replace("\r\n", "\n").replace('\r', "\n")
    } else {
        text.to_owned()
    }
}

const COMMENT_BEGIN: &str = "<!--";
const COMMENT_END: &str = "-->";

fn clear_html_comment_text(text: &str) -> String {
    let mut out = text.to_owned();
    let mut i = 0;
    let mut line_start = 0;
    let mut searched = 0;
    while let Some(found) = out[i..].find(COMMENT_BEGIN) {
        let begin = i + found;
        if let Some(newline) = out[searched..begin].rfind('\n') {
            line_start = searched + newline + 1;
        }
        searched = begin;
        let Some(end_found) = out[begin + 2..].find(COMMENT_END) else {
            break;
        };
        let end = begin + 2 + end_found;
        if end > begin + COMMENT_BEGIN.len() {
            let content = &out[begin + COMMENT_BEGIN.len()..end];
            let pre = &out[line_start..begin];
            let is_block = pre.trim().is_empty();
            let could_be_table = pre.trim_start_matches(' ').starts_with('|');
            let spans_cells = could_be_table && content.contains('\n');
            let valid = is_block
                || !(spans_cells
                    || content.starts_with('>')
                    || content.starts_with("->")
                    || content.ends_with('-')
                    || content.contains("--"));
            if valid {
                let cleared = clear_comment_content(content);
                out.replace_range(begin + COMMENT_BEGIN.len()..end, &cleared);
            }
        }
        i = end + COMMENT_END.len();
    }
    out
}

fn clear_comment_content(content: &str) -> String {
    let segments: Vec<&str> = content.split('\n').collect();
    let last = segments.len() - 1;
    segments
        .iter()
        .enumerate()
        .map(|(index, line)| {
            let trimmed_len = if index == last {
                line.len()
            } else {
                line.trim_end_matches(' ').len()
            };
            let head = &line[..trimmed_len];
            let cleared: String = head
                .chars()
                .map(|c| match c.len_utf8() {
                    _ if c == ' ' => " ",
                    1 => ".",
                    2 => "\u{b7}",
                    3 => "\u{2026}",
                    _ => "\u{b7}\u{b7}",
                })
                .collect();
            format!("{cleared}{}", ".".repeat(line.len() - trimmed_len))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use regex::Regex;

    use super::{COUNTED_IN_A_BYTE, Source, front_matter, utf16_len};

    #[test]
    fn counts_utf16_units_of_any_length() {
        for written in ["a", "\u{e9}", "\u{8a9e}", "\u{1f600}", "a\u{1f600}\u{8a9e}"] {
            for times in 0..=COUNTED_IN_A_BYTE + 2 {
                let text = written.repeat(times);
                assert_eq!(utf16_len(&text), text.encode_utf16().count(), "{text}");
            }
        }
    }

    #[test]
    fn front_matter_ends_where_the_pattern_of_markdownlint_ends() {
        const PARTS: [&str; 10] = [
            "---", "+++", "...", "{", "}", " ", "\n", "a", "\u{2028}", "\u{3000}",
        ];
        let pattern = Regex::new(
            r"(?m)\A((---[^\S\r\n\u{2028}\u{2029}]*$(?<yaml>[\s\S]+?)^---\s*)|(\+\+\+[^\S\r\n\u{2028}\u{2029}]*$[\s\S]+?^(\+\+\+|\.\.\.)\s*)|(\{[^\S\r\n\u{2028}\u{2029}]*$[\s\S]+?^\}\s*))(\n|\z)",
        )
        .expect("the pattern compiles");
        for length in 0..=6u32 {
            for number in 0..PARTS.len().pow(length) {
                let text: String = (0..length)
                    .map(|place| PARTS[number / PARTS.len().pow(place) % PARTS.len()])
                    .collect();
                let expected = pattern.captures(&text).map_or((None, 0), |found| {
                    let yaml = found.name("yaml").map(|lines| {
                        let start = lines.start() + 1;
                        (start, start.max(lines.end() - 1))
                    });
                    (yaml, found.get_match().end())
                });
                assert_eq!(front_matter(&text), expected, "{text:?}");
            }
        }
    }

    #[test]
    fn splits_front_matter() {
        let source = Source::new("---\ntitle: x\n---\n# Heading\n");
        assert_eq!(source.body_line, 3);
        assert_eq!(source.line(3), "# Heading");
        assert_eq!(
            source.yaml.map(|(s, e)| &source.text[s..e]),
            Some("title: x")
        );
    }

    #[test]
    fn finds_yaml_only_between_dashes() {
        for (raw, yaml) in [
            ("---\n---\n", Some("")),
            ("---\n\n---", Some("")),
            ("---\r\na: 1\r\nb: 2\r\n---", Some("a: 1\nb: 2")),
            ("+++\na = 1\n+++\n", None),
            ("{\n\"a\": 1\n}\n", None),
            ("---\na: 1\n", None),
            ("# A\n", None),
        ] {
            let source = Source::new(raw);
            assert_eq!(
                source.yaml.map(|(s, e)| &source.text[s..e]),
                yaml,
                "{raw:?}"
            );
        }
    }

    #[test]
    fn hides_comment_text() {
        let source = Source::new("a <!-- secret --> b\n");
        assert_eq!(source.sanitized_line(0), "a <!-- ...... --> b");
    }
}
