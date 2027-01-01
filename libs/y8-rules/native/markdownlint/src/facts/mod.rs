mod autolinks;
mod code;
mod columns;
mod comments;
mod containers;
mod headings;
mod html;
mod lines;
mod links;
mod lists;
mod references;
mod spans;
mod tables;
mod text_runs;

pub use autolinks::{bare_urls, holds_autolink, literal_autolinks};
pub use code::{CodeSpan, code_spans};
pub use columns::{columns_after, utf16_len};
pub use comments::is_comment;
pub use containers::{HOLDERS, is_indented_with_tab, is_list_marker};
pub use headings::{AtxLine, Heading, HeadingStyle, TitleLine};
pub use html::{HtmlTag, attribute, html_text_runs, without_markup};
pub use lines::{LineCursor, LineSet, is_blank_line};
pub use links::{Link, Resource, defined_destination, unescape};
pub use lists::Item;
pub use references::definition_label;
pub use spans::Spans;
pub use tables::{Piece, Row};

pub use text_runs::TextRun;

use std::cell::OnceCell;

use vpa_lintframe::Lines;
use y8_core::{Document, Source, Tree};

use code::{CodeBlock, InlineSpans};
use containers::Container;
use lists::List;
use references::ReferenceData;
use tables::Table;

pub struct Facts<'doc> {
    pub source: &'doc Source,
    pub tree: &'doc Tree,
    places: Lines<'doc>,
    sanitized: OnceCell<Option<String>>,
    headings: OnceCell<Vec<Heading>>,
    code_blocks: OnceCell<Vec<CodeBlock<'doc>>>,
    html_tags: OnceCell<Vec<HtmlTag<'doc>>>,
    inline_spans: OnceCell<InlineSpans>,
    references: OnceCell<ReferenceData>,
    tables: OnceCell<Vec<Table>>,
    lists: OnceCell<Vec<List>>,
    links: OnceCell<Vec<Link<'doc>>>,
    code_lines: OnceCell<LineSet>,
    ignored_lines: OnceCell<LineSet>,
    definition_lines: OnceCell<LineSet>,
    quotes: OnceCell<[Vec<usize>; 2]>,
    containers: OnceCell<Vec<Container>>,
    has_title: OnceCell<bool>,
    text_runs: OnceCell<Vec<TextRun>>,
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
