use memchr::memmem;
use y8_core::Source;

const COMMENT_BEGIN: &str = "<!--";
const COMMENT_END: &str = "-->";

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
    use y8_core::Document;

    use super::without_comment_text;

    #[test]
    fn hides_comment_text() {
        let source = Document::parse("a <!-- secret --> b\n").source;
        assert_eq!(
            without_comment_text(&source).as_deref(),
            Some("a <!-- ...... --> b\n")
        );
    }
}
