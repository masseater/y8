use memchr::memchr2;
use vpa_lintframe::languages::markdown::{Tag, after_quotes};

use super::Facts;

pub struct Row {
    pub line: usize,
    pub start: usize,
    pub end: usize,
    pub leading: bool,
    pub trailing: bool,
    pub cells: usize,
}

pub struct Table {
    pub first: usize,
    pub last: usize,
    pub rows: Vec<Row>,
}

const fn is_ws(byte: u8) -> bool {
    byte == b' ' || byte == b'\t'
}

#[derive(Clone, Copy)]
pub enum Piece {
    Divider(usize),
    Whitespace(usize, usize),
    Content,
}

fn row(facts: &Facts<'_>, line: usize, region: usize, delimiter: bool) -> Row {
    let end = facts.source.line_range(line).1;
    let written = &facts.source.text[region..end];
    let text = written.trim_start_matches([' ', '\t']);
    let bytes = text.as_bytes();
    let mut dividers = 0;
    let mut last = None;
    let mut at = 0;
    while let Some(found) = bytes.get(at..).and_then(|rest| memchr2(b'|', b'\\', rest)) {
        at += found;
        if bytes[at] == b'\\' {
            at += 2;
        } else {
            dividers += 1;
            last = Some(at);
            at += 1;
        }
    }
    let leading = text.starts_with('|');
    let trailing = last.is_some_and(|last| {
        text[last + 1..].trim_start_matches([' ', '\t']).is_empty() && (dividers > 1 || !leading)
    });
    Row {
        line,
        start: if delimiter { region } else { end - text.len() },
        end,
        leading,
        trailing,
        cells: dividers + usize::from(!leading) - usize::from(trailing),
    }
}

fn read_tables(facts: &Facts<'_>) -> Vec<Table> {
    facts
        .tree
        .of(Tag::Table)
        .map(|(id, node)| {
            let first = facts.source.line_of(node.start);
            let last = facts
                .source
                .line_of(facts.last_written(node.start, node.end));
            let last = (first + 2..=last)
                .find(|&line| after_quotes(facts.source.line(line)).starts_with(":::"))
                .map_or(last, |line| line - 1);
            let rows = (first..=last)
                .map(|line| {
                    let region = if line == first {
                        node.start
                    } else {
                        facts.content_start(id, line)
                    };
                    let (line_start, line_end) = facts.source.line_range(line);
                    row(
                        facts,
                        line,
                        region.clamp(line_start, line_end),
                        line == first + 1,
                    )
                })
                .collect();
            Table { first, last, rows }
        })
        .collect()
}

impl Facts<'_> {
    pub fn tables(&self) -> &[Table] {
        self.tables.get_or_init(|| read_tables(self))
    }

    pub fn pieces(&self, from: usize, end: usize) -> Vec<Piece> {
        let bytes = self.source.text.as_bytes();
        let skip = |mut at: usize| {
            while at < end && is_ws(bytes[at]) {
                at += 1;
            }
            at
        };
        let mut at = skip(from);
        let mut pieces = Vec::new();
        while at < end {
            if bytes[at] == b'|' {
                pieces.push(Piece::Divider(at));
                at += 1;
            } else if is_ws(bytes[at]) {
                pieces.push(Piece::Whitespace(at, skip(at)));
                at = skip(at);
            } else {
                let mut last = at;
                while at < end && bytes[at] != b'|' {
                    if bytes[at] == b'\\' && at + 1 < end {
                        at += 1;
                    }
                    if !is_ws(bytes[at]) {
                        last = at;
                    }
                    at += 1;
                }
                pieces.push(Piece::Content);
                if last + 1 < at {
                    pieces.push(Piece::Whitespace(last + 1, at));
                }
            }
        }
        pieces
    }

    pub fn dividers(&self, row: &Row) -> impl Iterator<Item = usize> {
        self.pieces(row.start, row.end)
            .into_iter()
            .filter_map(|piece| match piece {
                Piece::Divider(at) => Some(at),
                _ => None,
            })
    }
}
