use y8_core::{Kind, Tag, after_quotes};

use super::Facts;
use super::columns::columns_after;

fn item_content_offset(facts: &Facts<'_>, item_start: usize) -> usize {
    let line = facts.source.line_of(item_start);
    let (line_start, line_end) = facts.source.line_range(line);
    let columns = |end: usize| columns_after(0, &facts.source.text[line_start..item_start + end]);
    let rest = &facts.source.text[item_start..line_end];
    let digits = rest.len() - rest.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    let marker = (digits + 1).min(rest.len());
    let gap = rest[marker..].len() - rest[marker..].trim_start_matches([' ', '\t']).len();
    let is_text_after = marker + gap < rest.len() && columns(marker + gap) - columns(marker) <= 4;
    item_start + marker + if is_text_after { gap } else { gap.min(1) }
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

pub fn offset_after_quotes(line: &str, quotes: usize) -> Option<usize> {
    let mut at = 0;
    for _ in 0..quotes {
        let rest = line[at..].trim_start_matches(' ').strip_prefix('>')?;
        at = line.len() - rest.strip_prefix(' ').unwrap_or(rest).len();
    }
    Some(at)
}

pub fn first_column(before_content: &str) -> usize {
    before_content.rfind('>').map_or(0, |quote| {
        let after = quote + 1;
        after + usize::from(before_content[after..].starts_with(' '))
    })
}

pub fn is_indented_with_tab(line: &str) -> bool {
    let text = line.trim_start_matches(|c: char| " \t>-+*.)".contains(c) || c.is_ascii_digit());
    line[..line.len() - text.len()].contains('\t')
}

impl Facts<'_> {
    pub fn content_start(&self, id: u32, line: usize) -> usize {
        let (line_start, _) = self.source.line_range(line);
        for (_, ancestor) in self.tree.ancestors(id) {
            match ancestor.kind {
                Kind::BlockQuote => {
                    let (_, line_end) = self.source.line_range(line);
                    let line_text = &self.source.text[line_start..line_end];
                    let prefix = &line_text[..line_text.len() - after_quotes(line_text).len()];
                    if let Some(pos) = prefix.rfind('>') {
                        let after = line_start + pos + 1;
                        return if self.source.text[after..].starts_with([' ', '\t']) {
                            after + 1
                        } else {
                            after
                        };
                    }
                    return line_start;
                }
                Kind::ListItem => {
                    let item_line = self.source.line_of(ancestor.start);
                    let offset = item_content_offset(self, ancestor.start);
                    if item_line == line {
                        return offset;
                    }
                    let column = offset - self.source.line_range(item_line).0;
                    return (line_start + column).min(self.tree.node(id).start);
                }
                _ => {}
            }
        }
        line_start
    }

    pub fn after_indentation(&self, from: usize) -> usize {
        let (_, end) = self.source.line_range(self.source.line_of(from));
        let rest = &self.source.text[from..end];
        end - rest.trim_start_matches([' ', '\t', '>']).len()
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

    pub fn quote_prefix_len(&self, line: usize) -> usize {
        let text = self.source.line(line).as_bytes();
        let mut index = 0;
        let mut end = 0;
        loop {
            while matches!(text.get(index), Some(b' ' | b'\t')) {
                index += 1;
            }
            if text.get(index) != Some(&b'>') {
                break;
            }
            index += 1;
            if matches!(text.get(index), Some(b' ' | b'\t')) {
                index += 1;
            }
            end = index;
        }
        end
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
