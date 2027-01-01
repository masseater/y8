use y8_core::{Kind, Kinds, Node, Tag, after_quotes};

use super::Facts;
use super::columns::TAB_STOP;

const CONTAINERS: Kinds = Kinds::of([Tag::BlockQuote, Tag::ListItem, Tag::FootnoteDefinition]);

pub const HOLDERS: Kinds = CONTAINERS.with(Tag::List);

const MOST_BEFORE_MARK: usize = 3;

const MOST_AFTER_MARKER: usize = 4;

const FOOTNOTE_INDENT: usize = 4;

#[derive(Clone, Copy)]
struct Place {
    at: usize,
    column: usize,
    reached: usize,
}

impl Place {
    fn blanks(self, line: &str, most: usize) -> (Self, usize) {
        let mut place = self;
        while place.column < self.column + most {
            if place.column == place.reached {
                match line.as_bytes().get(place.at) {
                    Some(b' ') => place.reached += 1,
                    Some(b'\t') => place.reached += TAB_STOP - place.reached % TAB_STOP,
                    _ => break,
                }
                place.at += 1;
            }
            place.column += 1;
        }
        (place, place.column - self.column)
    }

    fn after_mark(self, line: &str, length: usize) -> Self {
        let columns = line[self.at..][..length].chars().count();
        Self {
            at: self.at + length,
            column: self.reached + columns,
            reached: self.reached + columns,
        }
    }

    fn after_quote(self, line: &str) -> Option<Self> {
        let (before, _) = self.blanks(line, MOST_BEFORE_MARK);
        (before.column == before.reached && line[before.at..].starts_with('>'))
            .then(|| before.after_mark(line, 1).blanks(line, 1).0)
    }

    fn indented(self, line: &str, indent: usize) -> Option<Self> {
        let (inside, columns) = self.blanks(line, indent);
        (columns == indent || line[inside.at..].trim_start().is_empty()).then_some(inside)
    }
}

fn marker_length(written: &str) -> usize {
    let digits = written.len()
        - written
            .trim_start_matches(|c: char| c.is_ascii_digit())
            .len();
    (digits + 1).min(written.len())
}

fn inside_item(before: Place, line: &str, marker: usize) -> (Place, usize) {
    let (start, _) = before.blanks(line, marker - before.at);
    let after = start.after_mark(line, marker_length(&line[marker..]));
    let (content, gap) = after.blanks(line, usize::MAX - after.column);
    if gap <= MOST_AFTER_MARKER && content.at < line.len() {
        (content, content.column - before.column)
    } else {
        (after.blanks(line, 1).0, after.column + 1 - before.column)
    }
}

pub struct Container {
    id: u32,
    first: usize,
    inside: Vec<Option<Place>>,
}

impl Container {
    fn place(&self, line: usize) -> Option<Place> {
        *self.inside.get(line.checked_sub(self.first)?)?
    }
}

fn read_container(facts: &Facts<'_>, known: &[Container], id: u32, node: &Node) -> Container {
    let holder = facts
        .tree
        .ancestors(id)
        .find(|(_, above)| CONTAINERS.has(above.kind.tag()));
    let holder = holder.and_then(|(above, _)| container_of(known, above));
    let before = |line: usize| match holder {
        Some(holder) => holder.place(line),
        None => Some(Place {
            at: 0,
            column: 0,
            reached: 0,
        }),
    };
    let (first, last) = facts.lines_of(node);
    let line = facts.source.line(first);
    let start = node.start - facts.source.line_range(first).0;
    let opened = match node.kind {
        Kind::ListItem => before(first).map(|before| inside_item(before, line, start)),
        Kind::FootnoteDefinition { .. } => before(first).map(|before| {
            let label = line[start..].find("]:").map_or(0, |end| end + "]:".len());
            let after = before
                .blanks(line, start - before.at)
                .0
                .after_mark(line, label);
            (
                after.blanks(line, usize::MAX - after.column).0,
                FOOTNOTE_INDENT,
            )
        }),
        _ => None,
    };
    let inside = (first..=last)
        .map(|at| {
            let line = facts.source.line(at);
            match opened {
                _ if node.kind == Kind::BlockQuote => before(at)?.after_quote(line),
                Some((place, _)) if at == first => Some(place),
                Some((_, indent)) => before(at)?.indented(line, indent),
                None => None,
            }
        })
        .collect();
    Container { id, first, inside }
}

fn container_of(known: &[Container], id: u32) -> Option<&Container> {
    let at = known.binary_search_by_key(&id, |container| container.id);
    at.ok().map(|at| &known[at])
}

fn read_containers(facts: &Facts<'_>) -> Vec<Container> {
    let mut known = Vec::new();
    for (id, node) in facts.tree.of(CONTAINERS) {
        let container = read_container(facts, &known, id, node);
        known.push(container);
    }
    known
}

fn quote_marks(line: &str, quotes: usize) -> String {
    let mut marks = String::new();
    let mut left = quotes;
    for c in line.chars() {
        let is_marker = matches!(
            c,
            ' ' | '\t' | '>' | '-' | '+' | '*' | '.' | ')' | '0'..='9'
        );
        if left == 0 || !is_marker {
            break;
        }
        marks.push(if c == '>' { '>' } else { ' ' });
        left -= usize::from(c == '>');
    }
    marks.trim_end().to_owned()
}

pub fn is_list_marker(text: &str) -> bool {
    let digits = text.len() - text.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    let rest = &text[digits..];
    let marker = if digits > 0 {
        rest.starts_with(['.', ')'])
    } else {
        rest.starts_with(['-', '+', '*'])
    };
    marker && rest[1..].chars().next().is_none_or(char::is_whitespace)
}

pub fn is_indented_with_tab(line: &str) -> bool {
    let text = line.trim_start_matches(|c: char| " \t>-+*.)".contains(c) || c.is_ascii_digit());
    line[..line.len() - text.len()].contains('\t')
}

impl Facts<'_> {
    pub fn inside(&self, container: u32, line: usize) -> Option<usize> {
        let containers = self.containers.get_or_init(|| read_containers(self));
        let place = container_of(containers, container)?.place(line)?;
        Some(self.source.line_range(line).0 + place.at)
    }

    pub fn content_start(&self, id: u32, line: usize) -> usize {
        self.tree
            .ancestors(id)
            .filter(|(_, above)| CONTAINERS.has(above.kind.tag()))
            .find_map(|(container, _)| self.inside(container, line))
            .unwrap_or_else(|| self.source.line_range(line).0)
    }

    pub fn inside_quotes(&self, id: u32, line: usize) -> Option<usize> {
        let quote = self
            .tree
            .ancestors(id)
            .find(|(_, above)| above.kind == Kind::BlockQuote);
        quote.map_or_else(
            || Some(self.source.line_range(line).0),
            |(quote, _)| self.inside(quote, line),
        )
    }

    pub fn after_indentation(&self, from: usize) -> usize {
        let (_, end) = self.source.line_range(self.source.line_of(from));
        let rest = &self.source.text[from..end];
        end - after_quotes(rest).len()
    }

    fn quotes_around(&self, place: usize) -> usize {
        let bounds = self.quotes.get_or_init(|| {
            let quotes = self.tree.of(Tag::BlockQuote);
            let (mut starts, mut lasts): (Vec<_>, Vec<_>) = quotes
                .map(|(_, node)| (node.start, self.last_before_breaks(node)))
                .unzip();
            starts.sort_unstable();
            lasts.sort_unstable();
            [starts, lasts]
        });
        let [begun, over] = bounds
            .each_ref()
            .map(|places| places.partition_point(|&bound| bound <= place));
        begun - over
    }

    pub fn quote_marks_above(&self, line: usize) -> String {
        let (_, end) = self.source.line_range(line - 1);
        let around = self.quotes_around(end);
        [line - 1, line]
            .map(|line| quote_marks(self.source.line(line), around))
            .into_iter()
            .max_by_key(|marks| marks.matches('>').count())
            .unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use crate::apply_fixes::{defaults, found};

    fn places(name: &str, text: &str) -> Vec<(Option<u32>, Option<u32>, Option<u32>)> {
        let found = found(&defaults(&[name]), text);
        let places = found[0]
            .iter()
            .map(|one| (one.line, one.column, one.length));
        places.collect()
    }

    #[test]
    fn a_quote_mark_in_code_is_code() {
        for (name, text) in [
            ("MD014", "> ```\n> > $ a\n> ```\n"),
            ("MD014", ">     $ a\n>     > $ b\n"),
            ("MD009", "```\na\n> ``` \n"),
            ("MD009", "- ```\n  a\n  > ``` \n"),
        ] {
            assert_eq!(places(name, text), [], "{name} {text:?}");
        }
    }

    #[test]
    fn the_marks_and_the_indents_around_a_block_are_not_its_own() {
        for (name, text, expected) in [
            ("MD014", "> - ```\n>   $ a\n>   ```\n", (2, 5, 2)),
            ("MD014", "1. > ```\n   > $ a\n   > ```\n", (2, 6, 2)),
            ("MD014", "-\t```\n\t$ a\n\t```\n", (2, 2, 2)),
            (
                "MD014",
                "[^a]: x\n\n    ```\n    $ a\n    ```\n\n[^a]\n",
                (4, 5, 2),
            ),
            ("MD023", "-\n   # b\n", (2, 3, 1)),
            ("MD023", "[^a]: x\n\n     # b\n", (3, 5, 1)),
            ("MD023", "> -  a\n>\n>     # b\n", (3, 6, 1)),
            ("MD027", "   > a\n>  b\n", (2, 3, 1)),
            ("MD027", "> - > a\n>   >  b\n", (2, 7, 1)),
            ("MD007", "- > - a\n  >    - b\n", (2, 1, 9)),
        ] {
            let (line, column, length) = expected;
            let expected = (Some(line), Some(column), Some(length));
            assert_eq!(places(name, text), [expected], "{name} {text:?}");
        }
    }

    #[test]
    fn a_list_in_a_quote_in_a_list_has_no_indent() {
        for text in ["> - > - a\n>   >   - b\n", "> - > - a\n"] {
            assert_eq!(places("MD007", text), [], "{text:?}");
        }
    }

    #[test]
    fn a_row_of_a_table_starts_after_the_marks_around_it() {
        for text in ["> - |a|\n>   |-|\n>   |b|\n", "[^a]: |a|\n    |-|\n"] {
            assert_eq!(places("MD055", text), [], "{text:?}");
        }
    }
}
