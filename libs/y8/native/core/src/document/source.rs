use memchr::memchr_iter;

use crate::written::MARK;

pub struct Source {
    pub text: String,
    pub line_starts: Vec<usize>,
    pub yaml: Option<(usize, usize)>,
    pub body_start: usize,
    pub body_line: usize,
}

impl Source {
    pub(crate) fn new(raw: &str) -> Self {
        let without_bom = raw.strip_prefix(MARK).unwrap_or(raw);
        let mut text = normalize_newlines(without_bom);
        let (yaml, mut body_start) = front_matter(&text);
        if body_start > 0 && body_start == text.len() && !text.ends_with('\n') {
            text.push('\n');
            body_start = text.len();
        }
        Self::divided(text, yaml, body_start)
    }

    pub(crate) fn fragment(text: String) -> Self {
        Self::divided(text, None, 0)
    }

    fn divided(text: String, yaml: Option<(usize, usize)>, body_start: usize) -> Self {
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
    pub fn line_of(&self, offset: usize) -> usize {
        self.line_starts.partition_point(|&start| start <= offset) - 1
    }

    #[must_use]
    pub const fn body_lines(&self) -> std::ops::Range<usize> {
        self.body_line..self.line_count()
    }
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

#[cfg(test)]
mod tests {
    use regex::Regex;

    use super::{Source, front_matter};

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
}
