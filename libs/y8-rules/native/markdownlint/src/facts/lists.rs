use y8_core::{Kind, Kinds, Tag};

use super::Facts;
use super::lines::is_blank_line;

pub struct Item {
    pub id: u32,
    pub line: usize,
    pub marker: usize,
    pub value: (usize, usize),
    pub whitespace: Option<(usize, usize)>,
    pub prefix_end: usize,
}

pub struct List {
    pub id: u32,
    pub ordered: bool,
    pub first: usize,
    pub last: usize,
    pub items: Vec<Item>,
}

impl Item {
    pub const fn content(&self) -> usize {
        match self.whitespace {
            Some((_, end)) => end,
            None => self.prefix_end + 1,
        }
    }
}

const HOLDERS: Kinds = Kinds::of([
    Tag::List,
    Tag::ListItem,
    Tag::BlockQuote,
    Tag::FootnoteDefinition,
]);

fn item(facts: &Facts<'_>, id: u32) -> Item {
    let bytes = facts.source.text.as_bytes();
    let mut marker = facts.tree.node(id).start;
    while matches!(bytes.get(marker), Some(b' ' | b'\t' | b'\n' | b'>')) {
        marker += 1;
    }
    let mut value_end = marker;
    while bytes.get(value_end).is_some_and(u8::is_ascii_digit) {
        value_end += 1;
    }
    let marker_end = value_end + 1;
    let line = facts.source.line_of(marker);
    let line_end = facts.source.line_range(line).1;
    let mut space_end = marker_end;
    while space_end < line_end && matches!(bytes[space_end], b' ' | b'\t') {
        space_end += 1;
    }
    let whitespace = if space_end == marker_end || space_end == line_end {
        None
    } else if space_end - marker_end > 4 {
        Some((marker_end, marker_end + 1))
    } else {
        Some((marker_end, space_end))
    };
    Item {
        id,
        line,
        marker,
        value: (marker, value_end),
        whitespace,
        prefix_end: whitespace.map_or(marker_end, |w| w.1),
    }
}

fn last_content_line(facts: &Facts<'_>, first: usize, last: usize) -> usize {
    let mut last = last;
    while last > first && is_blank_line(facts.masked_line(last)) {
        last -= 1;
    }
    last
}

fn read_lists(facts: &Facts<'_>) -> Vec<List> {
    facts
        .tree
        .of(Tag::List)
        .map(|(id, node)| {
            let items: Vec<Item> = facts
                .tree
                .children(id)
                .map(|(child, _)| item(facts, child))
                .collect();
            let first = items
                .first()
                .map_or_else(|| facts.source.line_of(node.start), |item| item.line);
            let last = facts
                .tree
                .descendants(id)
                .filter(|(_, node)| !HOLDERS.has(node.kind.tag()))
                .fold(
                    items.last().map_or(node.start, |item| item.marker),
                    |last, (_, node)| {
                        if node.end <= last {
                            return last;
                        }
                        last.max(facts.last_written(node.start, node.end))
                    },
                );
            List {
                id,
                ordered: matches!(node.kind, Kind::List { ordered: true, .. }),
                first,
                last: last_content_line(facts, first, facts.source.line_of(last)),
                items,
            }
        })
        .collect()
}

impl Facts<'_> {
    pub fn lists(&self) -> &[List] {
        self.lists.get_or_init(|| read_lists(self))
    }
}
