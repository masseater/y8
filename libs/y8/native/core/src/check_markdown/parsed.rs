use crate::tree::Node;
use std::collections::{HashMap, HashSet};

pub struct CodeBlock<'a> {
    pub id: u32,
    pub node: &'a Node,
    pub fenced: bool,
    pub first: usize,
    pub last: usize,
    pub closed: bool,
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
    pub references: HashMap<String, Vec<Usage>>,
    pub shortcuts: HashMap<String, Vec<Usage>>,
    pub undefined_footnotes: HashSet<String>,
    pub definitions: HashMap<String, (usize, String)>,
    pub definition_order: Vec<String>,
    pub duplicates: Vec<(String, usize)>,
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

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Piece {
    Divider(usize),
    Whitespace(usize, usize),
    Content(usize, usize),
}

pub struct Row {
    pub line: usize,
    pub start: usize,
    pub end: usize,
    pub pieces: Vec<Piece>,
    pub leading: bool,
    pub trailing: bool,
    pub cells: Vec<usize>,
}

pub struct Table {
    pub first: usize,
    pub last: usize,
    pub rows: Vec<Row>,
}
