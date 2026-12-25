use crate::source::{Source, utf16_len};
use crate::tree::{Kind, Tree};

const OPENING: &str = "<!--";
const CLOSING: &str = "-->";
const LINTERS: [&str; 2] = ["y8-", "markdownlint-"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Disable,
    Enable,
    DisableLine,
    DisableNextLine,
}

impl Action {
    fn named(word: &str) -> Option<Self> {
        match word.to_ascii_lowercase().as_str() {
            "y8-disable" => Some(Self::Disable),
            "y8-enable" => Some(Self::Enable),
            "y8-disable-line" => Some(Self::DisableLine),
            "y8-disable-next-line" => Some(Self::DisableNextLine),
            _ => None,
        }
    }

    #[must_use]
    pub const fn name(self) -> &'static str {
        match self {
            Self::Disable => "disable",
            Self::Enable => "enable",
            Self::DisableLine => "disable-line",
            Self::DisableNextLine => "disable-next-line",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Comment {
    pub action: Action,
    pub names: Vec<String>,
    pub line: usize,
    pub column: usize,
    pub length: usize,
    pub next_line: Option<usize>,
}

#[must_use]
pub fn has_comments(source: &Source) -> bool {
    source.text.contains(OPENING)
        && source
            .text
            .as_bytes()
            .windows(LINTERS[0].len())
            .any(|window| window.eq_ignore_ascii_case(LINTERS[0].as_bytes()))
}

struct Written {
    start: usize,
    end: usize,
}

#[derive(Default)]
struct Scan {
    open: bool,
    found: Vec<Written>,
}

impl Scan {
    fn read(&mut self, text: &str, start: usize, end: usize) {
        let mut at = start;
        loop {
            if self.open {
                let Some(closing) = text[at..end].find(CLOSING) else {
                    return;
                };
                at += closing + CLOSING.len();
                self.open = false;
            }
            let Some(opening) = text[at..end].find(OPENING) else {
                return;
            };
            let opening = at + opening;
            at = opening + OPENING.len();
            let Some(closing) = text[at..end].find(CLOSING) else {
                self.open = true;
                return;
            };
            at += closing + CLOSING.len();
            self.found.push(Written {
                start: opening,
                end: at,
            });
        }
    }
}

fn written_in(source: &Source, tree: &Tree) -> Vec<Written> {
    let mut found = Vec::new();
    for index in 0..source.body_line {
        let mut scan = Scan::default();
        let (start, end) = source.line_range(index);
        scan.read(&source.text, start, end);
        found.append(&mut scan.found);
    }
    for (_, node) in tree.iter() {
        let mut scan = Scan::default();
        match node.kind {
            Kind::HtmlBlock => {
                for &child in &node.children {
                    let part = tree.node(child);
                    scan.read(&source.text, part.start, part.end);
                }
            }
            Kind::InlineHtml if source.text[node.start..].starts_with(OPENING) => {
                scan.read(&source.text, node.start, node.end);
            }
            _ => {}
        }
        found.append(&mut scan.found);
    }
    found.sort_by_key(|comment| comment.start);
    found
}

fn words_of<'text>(source: &'text Source, comment: &Written) -> Option<Vec<&'text str>> {
    let inner = &source.text[comment.start + OPENING.len()..comment.end - CLOSING.len()];
    let words: Vec<&str> = inner.split_whitespace().collect();
    let first = words.first()?.to_ascii_lowercase();
    let is_instruction = LINTERS.iter().any(|linter| first.starts_with(linter));
    (is_instruction && !inner.contains('\n')).then_some(words)
}

fn is_blank(source: &Source, line: usize, text: &str) -> bool {
    let mark = if line < source.body_line { '#' } else { '>' };
    text.chars().all(|c| c.is_whitespace() || c == mark)
}

struct Instructions<'text> {
    source: &'text Source,
    comments: Vec<(Written, Vec<&'text str>)>,
}

impl Instructions<'_> {
    fn holds_nothing_else(&self, line: usize) -> bool {
        let (start, end) = self.source.line_range(line);
        let first = self
            .comments
            .partition_point(|(comment, _)| comment.start < start);
        let mut at = start;
        for (comment, _) in &self.comments[first..] {
            if comment.start >= end {
                break;
            }
            if !is_blank(self.source, line, &self.source.text[at..comment.start]) {
                return false;
            }
            at = comment.end;
        }
        is_blank(self.source, line, &self.source.text[at..end])
    }

    fn line_after(&self, line: usize) -> Option<usize> {
        (line + 1..self.source.line_count()).find(|&next| !self.holds_nothing_else(next))
    }

    fn read(&self, comment: &Written, words: &[&str]) -> Option<Comment> {
        let action = Action::named(words[0])?;
        let line = self.source.line_of(comment.start);
        Some(Comment {
            action,
            names: words[1..].iter().map(|&name| name.to_owned()).collect(),
            line: line + 1,
            column: self.source.column_of(comment.start),
            length: utf16_len(&self.source.text[comment.start..comment.end]),
            next_line: (action == Action::DisableNextLine)
                .then(|| self.line_after(line))
                .flatten()
                .map(|next| next + 1),
        })
    }
}

#[must_use]
pub fn comments_of(source: &Source, tree: &Tree) -> Vec<Comment> {
    let instructions = Instructions {
        source,
        comments: written_in(source, tree)
            .into_iter()
            .filter_map(|comment| {
                let words = words_of(source, &comment)?;
                Some((comment, words))
            })
            .collect(),
    };
    instructions
        .comments
        .iter()
        .filter_map(|(comment, words)| instructions.read(comment, words))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{Action, Comment, comments_of};
    use crate::source::Source;
    use crate::tree::Tree;

    fn comments_in(text: &str) -> Vec<Comment> {
        let source = Source::new(text);
        let tree = Tree::parse(&source.text, source.body_start);
        comments_of(&source, &tree)
    }

    fn places_in(text: &str) -> Vec<(usize, usize, Option<usize>)> {
        comments_in(text)
            .into_iter()
            .map(|comment| (comment.line, comment.column, comment.next_line))
            .collect()
    }

    #[test]
    fn reads_the_action_and_the_names() {
        assert_eq!(
            comments_in("😀 <!--Y8-Disable-Line a/b\ta/c --> x\n"),
            vec![Comment {
                action: Action::DisableLine,
                names: vec!["a/b".to_owned(), "a/c".to_owned()],
                line: 1,
                column: 4,
                length: 31,
                next_line: None,
            }]
        );
    }

    #[test]
    fn reads_comments_wherever_html_stands() {
        for text in [
            "<!-- y8-disable -->",
            "a <!-- y8-disable --> b",
            "# a <!-- y8-disable -->",
            "| a <!-- y8-disable --> |\n| --- |\n",
            "> - <!-- y8-disable -->\n",
            "<div>\n<!-- y8-disable -->\n</div>",
            "<!-- a --> <!-- y8-disable -->",
            "---\n# <!-- y8-disable -->\n---\n",
        ] {
            assert_eq!(comments_in(text).len(), 1, "{text:?}");
        }
    }

    #[test]
    fn leaves_out_what_is_no_comment_or_no_instruction() {
        for text in [
            "`<!-- y8-disable -->`",
            "``a\nb <!-- y8-disable -->``",
            "    <!-- y8-disable -->",
            "- a\n\n  ~~~\n  <!-- y8-disable -->\n  ~~~\n",
            "> ```\n> <!-- y8-disable -->\n",
            "<!--\n<!-- y8-disable -->\n",
            "<!-- <!-- y8-disable -->",
            "\\<!-- y8-disable -->",
            "<!-- y8-disabled -->",
            "<!-- y8-disable-file -->",
            "<!-- y8-disable\na/b -->",
            "<!-- markdownlint-disable -->",
            "<!-- -->",
        ] {
            assert_eq!(comments_in(text), Vec::new(), "{text:?}");
        }
    }

    #[test]
    fn a_next_line_comment_passes_over_blank_lines_and_other_instructions() {
        let next = "<!-- y8-disable-next-line -->";
        for (text, line) in [
            (format!("{next}\na\n"), Some(2)),
            (format!("{next}\n\n  \t\na\n"), Some(4)),
            (format!("> {next}\n>\n> a\n"), Some(3)),
            (
                format!("{next}\n<!-- markdownlint-disable --> <!-- y8-enable -->\na\n"),
                Some(3),
            ),
            (format!("{next}\n<!-- a -->\na\n"), Some(2)),
            (format!("{next}\n\n"), None),
            (next.to_owned(), None),
            (format!("---\n# {next}\n#\na: 1\n---\n"), Some(4)),
        ] {
            assert_eq!(places_in(&text)[0].2, line, "{text:?}");
        }
    }

    #[test]
    fn comments_come_in_the_order_of_the_file() {
        let text = "---\n# <!-- y8-disable -->\n---\n\n| <!-- y8-enable --> |\n| --- |\n\n<!-- y8-disable -->\n";
        assert_eq!(
            places_in(text),
            vec![(2, 3, None), (5, 3, None), (8, 1, None)]
        );
    }
}
