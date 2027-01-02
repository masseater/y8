use memchr::memmem;
use vpa_lintframe::languages::markdown::Source;

use super::Facts;

const COMMENT_BEGIN: &str = "<!--";

const COMMENT_END: &str = "-->";

pub fn comments(text: &str) -> impl Iterator<Item = (usize, usize)> {
    let mut at = 0;
    std::iter::from_fn(move || {
        let start = at + memmem::find(&text.as_bytes()[at..], COMMENT_BEGIN.as_bytes())?;
        let content = start + COMMENT_BEGIN.len();
        at = content
            + memmem::find(&text.as_bytes()[content..], COMMENT_END.as_bytes())?
            + COMMENT_END.len();
        Some((start, at))
    })
}

pub fn is_comment(text: &str) -> bool {
    text.trim_end_matches('\n')
        .strip_prefix(COMMENT_BEGIN)
        .and_then(|text| text.strip_suffix(COMMENT_END))
        .is_some_and(|comment| {
            !comment.starts_with('>') && !comment.starts_with("->") && !comment.ends_with('-')
        })
}

pub fn without_comments(line: &str) -> String {
    let mut rest = line.to_owned();
    loop {
        match (rest.find(COMMENT_BEGIN), rest.find(COMMENT_END)) {
            (Some(start), Some(end)) if start < end => {
                rest.drain(start..end + COMMENT_END.len());
            }
            (Some(start), None) => rest.truncate(start),
            (start, Some(_)) => {
                let last = rest[..start.unwrap_or(rest.len())].rfind(COMMENT_END);
                rest.drain(..last.map_or(0, |last| last + COMMENT_END.len()));
            }
            (None, None) => return rest,
        }
    }
}

impl Facts<'_> {
    pub fn sanitized(&self) -> &str {
        self.sanitized
            .get_or_init(|| without_comment_text(self.source))
            .as_deref()
            .unwrap_or(&self.source.text)
    }

    pub fn masked_line(&self, index: usize) -> &str {
        let (start, end) = self.source.line_range(index);
        &self.sanitized()[start..end]
    }
}

pub fn without_comment_text(source: &Source) -> Option<String> {
    let (front_matter, body) = source.text.split_at(source.body_start);
    memmem::find(body.as_bytes(), COMMENT_BEGIN.as_bytes())
        .map(|_| format!("{front_matter}{}", clear_html_comment_text(body)))
}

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
            let valid =
                is_block || !(spans_cells || content.ends_with('-') || content.contains("--"));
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
    use vpa_lintframe::languages::markdown::Document;

    use super::{without_comment_text, without_comments};

    #[test]
    fn hides_comment_text() {
        for (written, hidden) in [
            ("a <!-- secret --> b\n", "a <!-- ...... --> b\n"),
            ("<!-- aé日𠮷 -->\n", "<!-- .·…·· -->\n"),
            ("<!-- a  \n b -->\n", "<!-- ...\n . -->\n"),
            ("<!-- a --> <!-- b -->\n", "<!-- . --> <!-- . -->\n"),
            ("<!---->b<!-- c -->\n", "<!---->b<!-- . -->\n"),
            ("a <!-->b-->\n", "a <!-->b-->\n"),
            ("a <!--->b-->\n", "a <!--->b-->\n"),
            ("a <!--b--->\n", "a <!--b--->\n"),
            ("a <!--b--c-->\n", "a <!--b--c-->\n"),
            (" | <!--a\nb--> |\n", " | <!--a\nb--> |\n"),
            ("a <!-- b\n", "a <!-- b\n"),
        ] {
            let source = Document::parse(written).source;
            let text = without_comment_text(&source).expect("the text has a comment");
            assert_eq!(text, hidden);
            assert_eq!(text.len(), written.len());
        }
    }

    #[test]
    fn a_line_without_its_comments() {
        for (line, rest) in [
            ("a <!-- b --> c", "a  c"),
            ("a <!-- b", "a "),
            ("a --> b", " b"),
            ("a --> b <!-- c", " b "),
            ("a --> b --> c <!-- d --> e", " c  e"),
            ("a <!-- b --> c <!-- d --> e", "a  c  e"),
            ("a", "a"),
        ] {
            assert_eq!(without_comments(line), rest, "{line}");
        }
    }
}
