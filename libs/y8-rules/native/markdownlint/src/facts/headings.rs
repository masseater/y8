use regex::Regex;
use serde::Deserialize;
use y8_core::{Kind, Node, Source, Tag, Tree, after_quotes};

use super::Facts;
use crate::options::compiled;

pub struct Heading {
    pub id: u32,
    pub first: usize,
    pub last: usize,
    pub level: u8,
    pub style: HeadingStyle,
    pub content: (usize, usize),
    pub text: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HeadingStyle {
    Atx,
    AtxClosed,
    Setext,
}

impl HeadingStyle {
    pub const fn name(self) -> &'static str {
        match self {
            Self::Atx => "atx",
            Self::AtxClosed => "atx_closed",
            Self::Setext => "setext",
        }
    }
}

pub struct AtxLine {
    pub opening_gap: (usize, usize),
    pub content: (usize, usize),
    pub closing_gap: Option<(usize, usize)>,
}

impl AtxLine {
    pub fn read(line: &str) -> Self {
        let blanks = [' ', '\t'];
        let opened = line.len() - line.trim_start_matches('#').len();
        let start = line.len() - line[opened..].trim_start_matches(blanks).len();
        let written = line.trim_end_matches(blanks);
        let unclosed = written.trim_end_matches('#');
        let closes = unclosed.len() < written.len() && unclosed.ends_with(blanks);
        let closing_gap = closes.then(|| (unclosed.trim_end_matches(blanks).len(), unclosed.len()));
        let end = closing_gap.map_or(written.len(), |gap| gap.0);
        Self {
            opening_gap: (opened, start),
            content: (start, end.max(start)),
            closing_gap,
        }
    }
}

fn heading_content(
    source: &Source,
    node: &Node,
    lines: (usize, usize),
    setext: bool,
) -> (usize, usize) {
    if setext {
        let last = lines.1.saturating_sub(1).max(lines.0);
        let (_, line_end) = source.line_range(last);
        let text = source.text[node.start..line_end].trim_end_matches([' ', '\t']);
        (node.start, node.start + text.len())
    } else {
        let (_, line_end) = source.line_range(lines.0);
        let (start, end) = AtxLine::read(&source.text[node.start..line_end]).content;
        (node.start + start, node.start + end)
    }
}

fn heading_text(tree: &Tree, source: &Source, id: u32, (start, end): (usize, usize)) -> String {
    let mut text = String::new();
    let mut at = start;
    for (_, child) in tree.descendants(id) {
        if matches!(child.kind, Kind::InlineHtml) && child.start >= at && child.end <= end {
            text.push_str(&source.text[at..child.start]);
            at = child.end;
        }
    }
    text.push_str(source.text.get(at..end).unwrap_or_default());
    let lines: Vec<&str> = text.split('\n').map(after_quotes).collect();
    lines.join(" ").trim().to_owned()
}

fn read_headings(facts: &Facts<'_>) -> Vec<Heading> {
    facts
        .tree
        .of(Tag::Heading)
        .filter_map(|(id, node)| match node.kind {
            Kind::Heading { level, setext } => {
                let (first, last) = facts.lines_of(node);
                let style = if setext {
                    HeadingStyle::Setext
                } else if AtxLine::read(
                    &facts.source.text[node.start..facts.source.line_range(first).1],
                )
                .closing_gap
                .is_some()
                {
                    HeadingStyle::AtxClosed
                } else {
                    HeadingStyle::Atx
                };
                let content = heading_content(facts.source, node, (first, last), setext);
                Some(Heading {
                    id,
                    first,
                    last,
                    level,
                    style,
                    content,
                    text: heading_text(facts.tree, facts.source, id, content),
                })
            }
            _ => None,
        })
        .collect()
}

#[derive(Deserialize)]
#[serde(try_from = "String")]
pub enum TitleLine {
    Usual,
    Nowhere,
    Matching(Regex),
}

impl TryFrom<String> for TitleLine {
    type Error = String;

    fn try_from(written: String) -> Result<Self, String> {
        if written.is_empty() {
            return Ok(Self::Nowhere);
        }
        compiled(&written, true).map(Self::Matching)
    }
}

fn gives_title(line: &str) -> bool {
    let name = line.trim_start();
    let name = name.strip_prefix('"').unwrap_or(name);
    name.split_at_checked("title".len())
        .is_some_and(|(name, rest)| {
            name.eq_ignore_ascii_case("title")
                && rest
                    .strip_prefix('"')
                    .unwrap_or(rest)
                    .trim_start()
                    .starts_with([':', '='])
        })
}

impl Facts<'_> {
    pub fn headings(&self) -> &[Heading] {
        self.headings.get_or_init(|| read_headings(self))
    }

    pub fn has_title(&self, title: &TitleLine) -> bool {
        let has_line = |gives_title: &dyn Fn(&str) -> bool| {
            (0..self.source.body_line).any(|index| gives_title(self.source.line(index)))
        };
        match title {
            TitleLine::Usual => *self.has_title.get_or_init(|| has_line(&gives_title)),
            TitleLine::Nowhere => false,
            TitleLine::Matching(pattern) => has_line(&|line| pattern.is_match(line)),
        }
    }

    pub fn is_docfx_tab(&self, id: u32) -> bool {
        matches!(self.tree.node(id).kind, Kind::Heading { setext: false, .. })
            && self.tree.only_child(id).is_some_and(|(_, only)| {
                matches!(
                    &only.kind,
                    Kind::Link { destination, .. } if destination.starts_with("#tab/")
                )
            })
    }
}
