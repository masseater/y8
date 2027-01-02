use std::cell::OnceCell;

use vpa_lintframe::Lines;
use vpa_lintframe::languages::markdown::{Document, Source, Tree};

use super::code::{CodeBlock, InlineSpans};
use super::containers::Container;
use super::headings::Heading;
use super::html::HtmlTag;
use super::lines::LineSet;
use super::links::Link;
use super::lists::List;
use super::references::ReferenceData;
use super::tables::Table;
use super::text_runs::TextRun;

pub struct Facts<'doc> {
    pub source: &'doc Source,
    pub tree: &'doc Tree,
    pub(super) places: Lines<'doc>,
    pub(super) sanitized: OnceCell<Option<String>>,
    pub(super) headings: OnceCell<Vec<Heading>>,
    pub(super) code_blocks: OnceCell<Vec<CodeBlock<'doc>>>,
    pub(super) html_tags: OnceCell<Vec<HtmlTag<'doc>>>,
    pub(super) inline_spans: OnceCell<InlineSpans>,
    pub(super) references: OnceCell<ReferenceData>,
    pub(super) tables: OnceCell<Vec<Table>>,
    pub(super) lists: OnceCell<Vec<List>>,
    pub(super) links: OnceCell<Vec<Link<'doc>>>,
    pub(super) code_lines: OnceCell<LineSet>,
    pub(super) ignored_lines: OnceCell<LineSet>,
    pub(super) definition_lines: OnceCell<LineSet>,
    pub(super) quotes: OnceCell<[Vec<usize>; 2]>,
    pub(super) containers: OnceCell<Vec<Container>>,
    pub(super) has_title: OnceCell<bool>,
    pub(super) text_runs: OnceCell<Vec<TextRun>>,
}

impl<'doc> Facts<'doc> {
    pub fn new(document: &'doc Document) -> Self {
        Self {
            source: &document.source,
            tree: &document.tree,
            places: Lines::new(&document.source.text),
            sanitized: OnceCell::new(),
            headings: OnceCell::new(),
            code_blocks: OnceCell::new(),
            html_tags: OnceCell::new(),
            inline_spans: OnceCell::new(),
            references: OnceCell::new(),
            tables: OnceCell::new(),
            lists: OnceCell::new(),
            links: OnceCell::new(),
            code_lines: OnceCell::new(),
            ignored_lines: OnceCell::new(),
            definition_lines: OnceCell::new(),
            quotes: OnceCell::new(),
            containers: OnceCell::new(),
            has_title: OnceCell::new(),
            text_runs: OnceCell::new(),
        }
    }
}
