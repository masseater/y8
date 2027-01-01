use std::borrow::Cow;
use std::collections::BTreeMap;
use std::ops::Range;

use pulldown_cmark::{
    CodeBlockKind, Event, HeadingLevel, LinkType, Options, Parser, RefDefs, Tag as Start, TagEnd,
};

use super::source::after_quotes;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkKind {
    Inline,
    Reference,
    Collapsed,
    Shortcut,
    Autolink,
    Email,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kind {
    Document,
    Paragraph,
    Heading {
        level: u8,
        setext: bool,
    },
    BlockQuote,
    CodeBlock {
        fenced: bool,
        info: String,
    },
    HtmlBlock,
    List {
        ordered: bool,
        start: Option<u64>,
    },
    ListItem,
    FootnoteDefinition {
        label: String,
    },
    Table,
    TableHead,
    TableRow,
    TableCell,
    Emphasis,
    Strong,
    Strikethrough,
    Link {
        link: LinkKind,
        destination: String,
        title: String,
        label: String,
    },
    Image {
        link: LinkKind,
        destination: String,
        title: String,
        label: String,
    },
    Text,
    Code,
    Html,
    InlineHtml,
    SoftBreak,
    HardBreak,
    ThematicBreak,
    Math {
        display: bool,
    },
    MathBlock,
    FootnoteReference {
        label: String,
    },
    TaskListMarker {
        checked: bool,
    },
    Other,
}

impl Kind {
    #[must_use]
    pub const fn tag(&self) -> Tag {
        match self {
            Self::Document => Tag::Document,
            Self::Paragraph => Tag::Paragraph,
            Self::Heading { .. } => Tag::Heading,
            Self::BlockQuote => Tag::BlockQuote,
            Self::CodeBlock { .. } => Tag::CodeBlock,
            Self::HtmlBlock => Tag::HtmlBlock,
            Self::List { .. } => Tag::List,
            Self::ListItem => Tag::ListItem,
            Self::FootnoteDefinition { .. } => Tag::FootnoteDefinition,
            Self::Table => Tag::Table,
            Self::TableHead => Tag::TableHead,
            Self::TableRow => Tag::TableRow,
            Self::TableCell => Tag::TableCell,
            Self::Emphasis => Tag::Emphasis,
            Self::Strong => Tag::Strong,
            Self::Strikethrough => Tag::Strikethrough,
            Self::Link { .. } => Tag::Link,
            Self::Image { .. } => Tag::Image,
            Self::Text => Tag::Text,
            Self::Code => Tag::Code,
            Self::Html => Tag::Html,
            Self::InlineHtml => Tag::InlineHtml,
            Self::SoftBreak => Tag::SoftBreak,
            Self::HardBreak => Tag::HardBreak,
            Self::ThematicBreak => Tag::ThematicBreak,
            Self::Math { .. } => Tag::Math,
            Self::MathBlock => Tag::MathBlock,
            Self::FootnoteReference { .. } => Tag::FootnoteReference,
            Self::TaskListMarker { .. } => Tag::TaskListMarker,
            Self::Other => Tag::Other,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Tag {
    Document,
    Paragraph,
    Heading,
    BlockQuote,
    CodeBlock,
    HtmlBlock,
    List,
    ListItem,
    FootnoteDefinition,
    Table,
    TableHead,
    TableRow,
    TableCell,
    Emphasis,
    Strong,
    Strikethrough,
    Link,
    Image,
    Text,
    Code,
    Html,
    InlineHtml,
    SoftBreak,
    HardBreak,
    ThematicBreak,
    Math,
    MathBlock,
    FootnoteReference,
    TaskListMarker,
    Other,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Kinds(u32);

impl Kinds {
    #[must_use]
    pub const fn of<const N: usize>(tags: [Tag; N]) -> Self {
        let mut kinds = Self(0);
        let mut at = 0;
        while at < N {
            kinds = kinds.with(tags[at]);
            at += 1;
        }
        kinds
    }

    #[must_use]
    pub const fn with(self, tag: Tag) -> Self {
        Self(self.0 | 1 << tag as u32)
    }

    #[must_use]
    pub const fn has(self, tag: Tag) -> bool {
        self.0 >> tag as u32 & 1 == 1
    }

    #[must_use]
    pub const fn meets(self, other: Self) -> bool {
        self.0 & other.0 != 0
    }
}

impl From<Tag> for Kinds {
    fn from(tag: Tag) -> Self {
        Self::of([tag])
    }
}

impl<const N: usize> From<[Tag; N]> for Kinds {
    fn from(tags: [Tag; N]) -> Self {
        Self::of(tags)
    }
}

#[derive(Debug, Clone)]
pub struct Node {
    pub kind: Kind,
    pub start: usize,
    pub end: usize,
    pub parent: Option<u32>,
    pub above: Kinds,
    pub after: u32,
}

#[derive(Debug, Clone)]
pub struct Definition {
    pub label: String,
    pub destination: String,
    pub start: usize,
    pub end: usize,
}

#[derive(Debug, Default)]
pub struct Tree {
    pub nodes: Vec<Node>,
    tags: Vec<Tag>,
    in_order: bool,
    pub definitions: Vec<Definition>,
    pub undefined_references: Vec<UndefinedReference>,
    parsed_texts: Vec<(u32, String)>,
}

#[derive(Debug, Clone)]
pub struct UndefinedReference {
    pub label: String,
    pub link: LinkKind,
    pub start: usize,
    pub end: usize,
}

#[must_use]
pub fn options() -> Options {
    Options::ENABLE_TABLES
        | Options::ENABLE_FOOTNOTES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_GFM
        | Options::ENABLE_MATH
}

const fn link_kind(link: LinkType) -> LinkKind {
    match link {
        LinkType::Inline | LinkType::WikiLink { .. } => LinkKind::Inline,
        LinkType::Reference | LinkType::ReferenceUnknown => LinkKind::Reference,
        LinkType::Collapsed | LinkType::CollapsedUnknown => LinkKind::Collapsed,
        LinkType::Shortcut | LinkType::ShortcutUnknown => LinkKind::Shortcut,
        LinkType::Autolink => LinkKind::Autolink,
        LinkType::Email => LinkKind::Email,
    }
}

const fn level(level: HeadingLevel) -> u8 {
    match level {
        HeadingLevel::H1 => 1,
        HeadingLevel::H2 => 2,
        HeadingLevel::H3 => 3,
        HeadingLevel::H4 => 4,
        HeadingLevel::H5 => 5,
        HeadingLevel::H6 => 6,
    }
}

fn opens_atx_heading(text: &str) -> bool {
    let line = text.trim_start();
    let rest = line.trim_start_matches('#');
    (1..=6).contains(&(line.len() - rest.len()))
        && rest
            .chars()
            .next()
            .is_none_or(|next| matches!(next, ' ' | '\t' | '\n'))
}

fn container(tag: Start<'_>, text: &str, range: &Range<usize>) -> Kind {
    match tag {
        Start::Paragraph => Kind::Paragraph,
        Start::Heading { level: l, .. } => Kind::Heading {
            level: level(l),
            setext: !opens_atx_heading(&text[range.start..]),
        },
        Start::BlockQuote(_) => Kind::BlockQuote,
        Start::CodeBlock(CodeBlockKind::Fenced(info)) => Kind::CodeBlock {
            fenced: true,
            info: info.into_string(),
        },
        Start::CodeBlock(CodeBlockKind::Indented) => Kind::CodeBlock {
            fenced: false,
            info: String::new(),
        },
        Start::HtmlBlock => Kind::HtmlBlock,
        Start::List(start) => Kind::List {
            ordered: start.is_some(),
            start,
        },
        Start::Item => Kind::ListItem,
        Start::FootnoteDefinition(label) => Kind::FootnoteDefinition {
            label: label.into_string(),
        },
        Start::Table(_) => Kind::Table,
        Start::TableHead => Kind::TableHead,
        Start::TableRow => Kind::TableRow,
        Start::TableCell => Kind::TableCell,
        Start::Emphasis => Kind::Emphasis,
        Start::Strong => Kind::Strong,
        Start::Strikethrough => Kind::Strikethrough,
        Start::Link {
            link_type,
            dest_url,
            title,
            id,
        } => Kind::Link {
            link: link_kind(link_type),
            destination: dest_url.into_string(),
            title: title.into_string(),
            label: id.into_string(),
        },
        Start::Image {
            link_type,
            dest_url,
            title,
            id,
        } => Kind::Image {
            link: link_kind(link_type),
            destination: dest_url.into_string(),
            title: title.into_string(),
            label: id.into_string(),
        },
        _ => Kind::Other,
    }
}

fn leaf_kind(event: Event<'_>) -> Kind {
    match event {
        Event::Text(_) => Kind::Text,
        Event::Code(_) => Kind::Code,
        Event::Html(_) => Kind::Html,
        Event::InlineHtml(_) => Kind::InlineHtml,
        Event::SoftBreak => Kind::SoftBreak,
        Event::HardBreak => Kind::HardBreak,
        Event::Rule => Kind::ThematicBreak,
        Event::FootnoteReference(label) => Kind::FootnoteReference {
            label: label.into_string(),
        },
        Event::InlineMath(_) => Kind::Math { display: false },
        Event::DisplayMath(_) => Kind::Math { display: true },
        Event::TaskListMarker(checked) => Kind::TaskListMarker { checked },
        _ => Kind::Other,
    }
}

fn marker_at(text: &str, start: usize) -> usize {
    let written = &text[start..];
    start + written.len() - written.trim_start_matches([' ', '\t', '\n', '>']).len()
}

fn text_unlike_source<'event>(event: &'event Event<'_>, written: &str) -> Option<&'event str> {
    match event {
        Event::Text(text) | Event::Code(text) => {
            Some(text.as_ref()).filter(|text| *text != written)
        }
        _ => None,
    }
}

fn breaks_the_line(line_end: &str) -> bool {
    line_end.starts_with('\\') || line_end.trim_end_matches(['\r', '\n']).ends_with("  ")
}

fn undefined_reference(
    link: &pulldown_cmark::BrokenLink<'_>,
    body: &str,
    base: usize,
) -> Option<UndefinedReference> {
    if matches!(link.link_type, LinkType::Reference) && !body[link.span.clone()].contains("][") {
        return None;
    }
    Some(UndefinedReference {
        label: link.reference.to_string(),
        link: link_kind(link.link_type),
        start: link.span.start + base,
        end: link.span.end
            + base
            + if matches!(
                link.link_type,
                LinkType::Collapsed | LinkType::CollapsedUnknown
            ) && body[link.span.end..].starts_with("[]")
            {
                2
            } else {
                0
            },
    })
}

fn extend_collapsed(nodes: &mut [Node], text: &str) {
    for node in nodes {
        if let Kind::Link {
            link: LinkKind::Collapsed,
            ..
        }
        | Kind::Image {
            link: LinkKind::Collapsed,
            ..
        } = node.kind
            && text[node.end..].starts_with("[]")
        {
            node.end += 2;
        }
    }
}

fn definitions_in(written: &RefDefs<'_>, base: usize) -> Vec<Definition> {
    let mut definitions: Vec<Definition> = written
        .iter()
        .map(|(label, def)| Definition {
            label: label.to_owned(),
            destination: def.dest.to_string(),
            start: def.span.start + base,
            end: def.span.end + base,
        })
        .collect();
    definitions.sort_unstable_by_key(|definition| definition.start);
    definitions
}

const BYTES_PER_NODE: usize = 16;

impl Tree {
    pub(crate) fn parse(text: &str, base: usize) -> Self {
        let mut ends = BTreeMap::new();
        loop {
            let (masked, math) = mask_math(&text[base..], &ends);
            let (tree, misread) = Self::read(text, base, &masked, &math);
            match misread {
                Some(block) if ends.insert(block.start, block.end) != Some(block.end) => {}
                _ => return tree,
            }
        }
    }

    fn read(
        text: &str,
        base: usize,
        body: &str,
        math: &[Range<usize>],
    ) -> (Self, Option<Range<usize>>) {
        let broken = std::cell::RefCell::new(Vec::new());
        let mut callback = |link: pulldown_cmark::BrokenLink<'_>| {
            if let Some(reference) = undefined_reference(&link, body, base) {
                broken.borrow_mut().push(reference);
            }
            None
        };
        let parser = Parser::new_with_broken_link_callback(body, options(), Some(&mut callback));
        let definitions = definitions_in(parser.reference_definitions(), base);
        let expected = body.len() / BYTES_PER_NODE + 1;
        let mut nodes = Vec::with_capacity(expected);
        nodes.push(Node {
            kind: Kind::Document,
            start: base,
            end: text.len(),
            parent: None,
            above: Kinds::default(),
            after: 1,
        });
        let mut tags = Vec::with_capacity(expected);
        tags.push(Tag::Document);
        let mut stack: Vec<(u32, Kinds)> = vec![(0, Tag::Document.into())];
        let mut push =
            |nodes: &mut Vec<Node>, stack: &[(u32, Kinds)], kind: Kind, range: Range<usize>| {
                let &(parent, above) = stack.last().expect("root");
                let id = nodes.len() as u32;
                let tag = kind.tag();
                tags.push(tag);
                nodes.push(Node {
                    kind,
                    start: range.start + base,
                    end: range.end + base,
                    parent: Some(parent),
                    above,
                    after: id + 1,
                });
                (id, above.with(tag))
            };
        let mut math_ends = BTreeMap::new();
        let mut parsed_texts = Vec::new();
        let mut in_math = false;
        for (event, range) in parser.into_offset_iter() {
            if in_math {
                in_math = event != Event::End(TagEnd::HtmlBlock);
                continue;
            }
            match event {
                Event::Start(Start::HtmlBlock)
                    if math
                        .binary_search_by_key(&range.start, |block| block.start)
                        .is_ok() =>
                {
                    math_ends.insert(range.start, range.end);
                    push(&mut nodes, &stack, Kind::MathBlock, range);
                    in_math = true;
                }
                Event::Start(tag) => {
                    let range = match tag {
                        Start::List(_) | Start::Item => marker_at(body, range.start)..range.end,
                        _ => range,
                    };
                    let kind = container(tag, body, &range);
                    let opened = push(&mut nodes, &stack, kind, range);
                    stack.push(opened);
                }
                Event::End(_) => {
                    if let Some((closed, _)) = stack.pop() {
                        nodes[closed as usize].after = nodes.len() as u32;
                    }
                }
                Event::HardBreak if !breaks_the_line(&body[range.clone()]) => {
                    push(&mut nodes, &stack, Kind::SoftBreak, range);
                }
                leaf => {
                    if let Some(text) = text_unlike_source(&leaf, &body[range.clone()]) {
                        parsed_texts.push((nodes.len() as u32, text.to_owned()));
                    }
                    push(&mut nodes, &stack, leaf_kind(leaf), range);
                }
            }
        }
        nodes[0].after = nodes.len() as u32;
        extend_collapsed(&mut nodes, text);
        let misread = math.iter().find_map(|block| {
            let end = math_ends.get(&block.start).copied().unwrap_or(block.start);
            (end < block.end).then_some(block.start..end)
        });
        (
            Self {
                in_order: nodes.is_sorted_by_key(|node| node.start),
                nodes,
                tags,
                definitions,
                undefined_references: broken.into_inner(),
                parsed_texts,
            },
            misread,
        )
    }

    pub fn iter(&self) -> impl Iterator<Item = (u32, &Node)> {
        self.nodes.iter().enumerate().map(|(i, n)| (i as u32, n))
    }

    #[must_use]
    pub fn node(&self, id: u32) -> &Node {
        &self.nodes[id as usize]
    }

    #[must_use]
    pub fn parsed_text(&self, id: u32) -> Option<&str> {
        self.parsed_texts
            .binary_search_by_key(&id, |(node, _)| *node)
            .ok()
            .map(|at| self.parsed_texts[at].1.as_str())
    }

    pub fn ancestors(&self, id: u32) -> impl Iterator<Item = (u32, &Node)> {
        std::iter::successors(self.node(id).parent, |&p| self.node(p).parent)
            .map(|p| (p, self.node(p)))
    }

    pub fn descendants(&self, id: u32) -> impl Iterator<Item = (u32, &Node)> {
        (id + 1..self.node(id).after).map(|within| (within, self.node(within)))
    }

    pub fn children(&self, id: u32) -> impl Iterator<Item = (u32, &Node)> {
        let first = id + 1;
        let parent = self.node(id);
        std::iter::successors(
            (first < parent.after).then(|| (first, self.node(first))),
            |last| self.next_sibling(last.0),
        )
    }

    #[must_use]
    pub fn only_child(&self, id: u32) -> Option<(u32, &Node)> {
        self.children(id)
            .next()
            .filter(|(_, child)| child.after == self.node(id).after)
    }

    #[must_use]
    pub fn next_sibling(&self, id: u32) -> Option<(u32, &Node)> {
        let node = self.node(id);
        (node.after < self.node(node.parent?).after).then(|| (node.after, self.node(node.after)))
    }

    #[must_use]
    pub fn inside(&self, id: u32, kinds: impl Into<Kinds>) -> bool {
        self.node(id).above.meets(kinds.into())
    }

    pub fn between(&self, start: usize, end: usize) -> impl Iterator<Item = (u32, &Node)> {
        let first = if self.in_order {
            self.nodes.partition_point(|node| node.start < start)
        } else {
            0
        };
        (first as u32..)
            .zip(&self.nodes[first..])
            .take_while(move |(_, node)| !self.in_order || node.start <= end)
            .filter(move |(_, node)| start <= node.start && node.end <= end)
    }

    pub fn of(&self, kinds: impl Into<Kinds>) -> impl Iterator<Item = (u32, &Node)> {
        let kinds = kinds.into();
        self.tags
            .iter()
            .zip(&self.nodes)
            .enumerate()
            .filter(move |(_, (tag, _))| kinds.has(**tag))
            .map(|(id, (_, node))| (id as u32, node))
    }
}

fn after_containers(line: &str) -> &str {
    let text = after_quotes(line);
    let unnumbered = text.trim_start_matches(|c: char| c.is_ascii_digit());
    let after_marker = if unnumbered.len() < text.len() {
        unnumbered.strip_prefix(['.', ')'])
    } else {
        text.strip_prefix(['-', '+', '*'])
    };
    match after_marker {
        Some(rest) if rest.starts_with([' ', '\t']) => after_containers(rest),
        _ => text,
    }
}

enum Inside {
    Nothing,
    Fence(char, usize),
    Math(usize),
}

const MATH_OPENING: &[u8] = b"<?";
const MATH_CLOSING: &[u8] = b"?>";

fn mask_math<'body>(
    body: &'body str,
    known_ends: &BTreeMap<usize, usize>,
) -> (Cow<'body, str>, Vec<Range<usize>>) {
    if !body.contains("$$") {
        return (Cow::Borrowed(body), Vec::new());
    }
    let mut masked = body.as_bytes().to_vec();
    let mut blocks: Vec<Range<usize>> = Vec::new();
    let mut inside = Inside::Nothing;
    let mut line_start = 0;
    for line in body.split_inclusive('\n') {
        let content = line.trim_end();
        let end = line_start + content.len();
        if let (Inside::Math(_), Some(block)) = (&inside, blocks.last())
            && known_ends
                .get(&block.start)
                .is_some_and(|&known| line_start >= known)
        {
            inside = Inside::Nothing;
        }
        match inside {
            Inside::Math(length) => {
                let text = after_quotes(content);
                let closes = text.len() >= length && text.chars().all(|c| c == '$');
                hide_closings(&mut masked[line_start..end]);
                if closes {
                    masked[end - text.len()..][..MATH_CLOSING.len()].copy_from_slice(MATH_CLOSING);
                    inside = Inside::Nothing;
                }
                if let Some(block) = blocks.last_mut().filter(|_| !text.is_empty()) {
                    block.end = end;
                }
            }
            Inside::Fence(mark, length) => {
                let text = after_quotes(content);
                if text.chars().count() >= length && text.chars().all(|c| c == mark) {
                    inside = Inside::Nothing;
                }
            }
            Inside::Nothing => {
                let text = after_containers(content);
                let start = end - text.len();
                let mark = text.chars().next().unwrap_or(' ');
                let rest = text.trim_start_matches(mark);
                let length = text.len() - rest.len();
                if matches!(mark, '`' | '~') && length >= 3 && !(mark == '`' && rest.contains(mark))
                {
                    inside = Inside::Fence(mark, length);
                } else if mark == '$'
                    && length >= 2
                    && !rest.contains(mark)
                    && known_ends.get(&start) != Some(&start)
                {
                    hide_closings(&mut masked[start..end]);
                    masked[start..][..MATH_OPENING.len()].copy_from_slice(MATH_OPENING);
                    blocks.push(start..end);
                    inside = Inside::Math(length);
                }
            }
        }
        line_start += line.len();
    }
    let masked = String::from_utf8(masked).map_or(Cow::Borrowed(body), Cow::Owned);
    (masked, blocks)
}

fn hide_closings(line: &mut [u8]) {
    for byte in line.iter_mut().filter(|byte| **byte == b'?') {
        *byte = b'x';
    }
}

#[cfg(test)]
mod tests {
    use super::{Kind, Tag, Tree};

    #[test]
    fn tells_the_two_forms_of_a_heading_apart() {
        for (text, is_setext) in [
            ("# a", false),
            ("#\ta", false),
            ("#", false),
            ("  ## a", false),
            ("> # a", false),
            ("a\n===", true),
            ("#a\n===", true),
            ("  #a\n  ---", true),
            ("####### a\n===", true),
            ("> #a\n> ===", true),
            ("#\u{a0}a\n===", true),
        ] {
            let setext: Vec<bool> = Tree::parse(text, 0)
                .nodes
                .iter()
                .filter_map(|node| match node.kind {
                    Kind::Heading { setext, .. } => Some(setext),
                    _ => None,
                })
                .collect();
            assert_eq!(setext, vec![is_setext], "{text:?}");
        }
    }

    #[test]
    fn two_spaces_or_a_backslash_break_a_line() {
        for (text, breaks) in [
            ("a  \nb", true),
            ("a\\\nb", true),
            ("a\t  \r\nb", true),
            ("> a   \n> b", true),
            ("a \t\nb", false),
            ("a  \t\nb", false),
            ("a\nb", false),
        ] {
            let tree = Tree::parse(text, 0);
            assert_eq!(
                tree.iter()
                    .any(|(_, node)| matches!(node.kind, Kind::HardBreak)),
                breaks,
                "{text:?}"
            );
        }
    }

    #[test]
    fn keeps_the_parsed_text_only_where_it_differs_from_the_source() {
        for (text, parsed) in [
            ("a", vec![None]),
            ("a &amp; b", vec![None, Some("&"), None]),
            ("\\`a", vec![None, None]),
            ("`a`", vec![Some("a")]),
            ("`` `a` ``", vec![Some("`a`")]),
            ("| `a\\|b` |\n|-|", vec![Some("a|b")]),
            ("$$\nx?\n$$\n\na?", vec![None]),
        ] {
            let tree = Tree::parse(text, 0);
            let found: Vec<Option<&str>> = tree
                .iter()
                .filter(|(_, node)| matches!(node.kind, Kind::Text | Kind::Code))
                .map(|(id, _)| tree.parsed_text(id))
                .collect();
            assert_eq!(found, parsed, "{text:?}");
        }
    }

    #[test]
    fn a_list_and_its_items_start_at_a_marker() {
        for text in [
            "- a\n\t- b\n\t- c\n",
            "1.\ta\n\n\t- b\n\n\t\tc\n\t- d\n",
            "> - a\n>\t- b\n",
            "- a\n\n  \t+ b\n",
            "- a\n  - b\n",
            "  * a\n* b\n",
        ] {
            let tree = Tree::parse(text, 0);
            let is_marker = |c: char| matches!(c, '-' | '+' | '*' | '1');
            let markers = text.matches(is_marker).count();
            assert_eq!(tree.of(Tag::ListItem).count(), markers, "{text:?}");
            for (id, node) in tree.of([Tag::List, Tag::ListItem]) {
                assert!(
                    text[node.start..].starts_with(is_marker),
                    "{text:?} {id} {}",
                    node.start
                );
            }
        }
    }

    fn outline(tree: &Tree, id: u32) -> String {
        let node = tree.node(id);
        let kind = format!("{:?}", node.kind);
        let name = kind.split([' ', '{']).next().unwrap_or_default().to_owned();
        let parts: Vec<String> = tree.children(id).map(|(at, _)| outline(tree, at)).collect();
        if parts.is_empty() {
            return name;
        }
        format!("{name}({})", parts.join(" "))
    }

    #[test]
    fn reads_what_stands_around_a_math_block() {
        const LINK: &str = "Paragraph(Link(Text))";
        for (text, expected) in [
            ("$$\nx\n$$\n[a](b)\n", format!("MathBlock {LINK}")),
            ("[a](b)\n$$\nx\n$$\n", format!("{LINK} MathBlock")),
            ("$$\n\n?>\n[a](b)\n$$\n[a](b)", format!("MathBlock {LINK}")),
            ("$$\n[a](b)\n\n[a](b)\n", "MathBlock".to_owned()),
            (
                "$$\nx\n$$$\n[a](b)\n$$\n[a](b)\n",
                format!("MathBlock {LINK} MathBlock"),
            ),
            (
                "> $$\n> x\n\n[a](b)\n",
                format!("BlockQuote(MathBlock) {LINK}"),
            ),
            (
                "> $$\n> x\n> $$\n> [a](b)\n",
                format!("BlockQuote(MathBlock {LINK})"),
            ),
            (
                "- $$\n  x\n- [a](b)\n",
                "List(ListItem(MathBlock) ListItem(Link(Text)))".to_owned(),
            ),
            (
                "1.  a\n\n    $$\n    x\n    $$\n    [a](b)\n",
                format!("List(ListItem(Paragraph(Text) MathBlock {LINK}))"),
            ),
            (
                "- ```sh\n  $$\n  ```\n\n[a](b)\n",
                format!("List(ListItem(CodeBlock(Text))) {LINK}"),
            ),
            ("    $$\n\n[a](b)\n", format!("CodeBlock(Text) {LINK}")),
            (
                "<div>\n$$\n</div>\n\n[a](b)\n",
                format!("HtmlBlock(Html Html Html) {LINK}"),
            ),
        ] {
            let tree = Tree::parse(text, 0);
            assert_eq!(
                outline(&tree, 0),
                format!("Document({expected})"),
                "{text:?}"
            );
        }
    }

    #[test]
    fn a_math_block_ends_with_its_closing_line() {
        for (base, text, math) in [
            (0, "a\n\n$$\nx\n$$\nb\n", "$$\nx\n$$"),
            (0, "> a\n> $$\n> x\n> $$\n", "$$\n> x\n> $$"),
            (13, "---\na: 1\n---\n$$\nx", "$$\nx"),
        ] {
            let written: Vec<&str> = Tree::parse(text, base)
                .nodes
                .iter()
                .filter(|node| matches!(node.kind, Kind::MathBlock))
                .map(|node| text[node.start..node.end].trim_end())
                .collect();
            assert_eq!(written, vec![math], "{text:?}");
        }
    }
}
