use std::collections::HashSet;

use indexmap::IndexMap;

use crate::tree::Node;

pub struct CodeBlock<'a> {
    pub id: u32,
    pub node: &'a Node,
    pub fenced: bool,
    pub first: usize,
    pub last: usize,
    pub content: (usize, usize),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HeadingStyle {
    Atx,
    AtxClosed,
    Setext,
}

impl HeadingStyle {
    #[must_use]
    pub const fn name(self) -> &'static str {
        match self {
            Self::Atx => "atx",
            Self::AtxClosed => "atx_closed",
            Self::Setext => "setext",
        }
    }
}

pub struct Heading {
    pub id: u32,
    pub first: usize,
    pub last: usize,
    pub level: u8,
    pub style: HeadingStyle,
    pub text: String,
}

pub struct Usage {
    pub start: usize,
    pub end: usize,
}

#[derive(Default)]
pub struct ReferenceData {
    pub references: IndexMap<String, Vec<Usage>>,
    pub shortcuts: IndexMap<String, Vec<Usage>>,
    pub undefined_footnotes: HashSet<String>,
    pub definitions: IndexMap<String, usize>,
    pub duplicates: Vec<(String, usize)>,
}

#[derive(Default)]
pub struct InlineSpans {
    pub verbatim: Spans,
    pub math: Spans,
}

#[derive(Default)]
pub struct Spans(Vec<(usize, usize)>);

impl Spans {
    #[must_use]
    pub fn new(mut spans: Vec<(usize, usize)>) -> Self {
        spans.sort_unstable();
        spans.dedup_by(|next, last| {
            let touches = next.0 <= last.1;
            if touches {
                last.1 = last.1.max(next.1);
            }
            touches
        });
        Self(spans)
    }

    pub fn add(&mut self, spans: impl IntoIterator<Item = (usize, usize)>) {
        let mut all = std::mem::take(&mut self.0);
        all.extend(spans);
        *self = Self::new(all);
    }

    fn first_ending_after(&self, offset: usize) -> Option<(usize, usize)> {
        let at = self.0.partition_point(|&(_, end)| end <= offset);
        self.0.get(at).copied()
    }

    #[must_use]
    pub fn end_of(&self, offset: usize) -> Option<usize> {
        self.first_ending_after(offset)
            .filter(|&(start, _)| start <= offset)
            .map(|(_, end)| end)
    }

    #[must_use]
    pub fn hold(&self, offset: usize) -> bool {
        self.end_of(offset).is_some()
    }

    #[must_use]
    pub fn overlap(&self, start: usize, end: usize) -> bool {
        self.first_ending_after(start)
            .is_some_and(|(first, _)| first < end)
    }
}

pub struct HtmlTag<'a> {
    pub start: usize,
    pub text: &'a str,
    pub name: &'a str,
    pub close: bool,
    pub in_table: bool,
}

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
