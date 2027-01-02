use std::borrow::Cow;
use std::cell::LazyCell;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use indexmap::IndexMap;
use memchr::{memchr, memmem};
use regex::Regex;
use vpa_lintframe::languages::markdown::{Kind, Kinds, LinkKind, Tag, after_quotes};

use super::lines::is_blank_line;
use super::{Facts, LineSet};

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

const WRITTEN: Kinds = Tag::set([
    Tag::Paragraph,
    Tag::Heading,
    Tag::CodeBlock,
    Tag::HtmlBlock,
    Tag::MathBlock,
    Tag::Table,
    Tag::ThematicBreak,
    Tag::Text,
    Tag::Code,
    Tag::InlineHtml,
    Tag::Html,
    Tag::Math,
    Tag::Link,
    Tag::Image,
    Tag::Emphasis,
    Tag::Strong,
    Tag::Strikethrough,
]);

static ENTITY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"&(?:#\d+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);").expect("entity")
});

pub fn normalize_label(text: &str) -> String {
    let lower = text.to_lowercase();
    let mut words = lower.split_whitespace();
    let mut label = words.next().unwrap_or_default().to_owned();
    for word in words {
        label.push(' ');
        label.push_str(word);
    }
    label
}

pub fn definition_label(text: &str) -> Option<(&str, &str)> {
    let inner = text.strip_prefix('[')?;
    let close = memchr(b']', inner.as_bytes())?;
    let end = close + usize::from(inner[close..].starts_with("]]:"));
    let (label, rest) = inner.split_at(end);
    let rest = rest.strip_prefix("]:")?;
    (!label.is_empty() && !label.ends_with('\\')).then_some((label, rest))
}

fn add_usage(
    facts: &Facts<'_>,
    data: &mut ReferenceData,
    shortcut: bool,
    label: &str,
    (start, end): (usize, usize),
) {
    if facts.math().hold(start) {
        return;
    }
    let map = if shortcut {
        &mut data.shortcuts
    } else {
        &mut data.references
    };
    map.entry(normalize_label(label))
        .or_default()
        .push(Usage { start, end });
}

fn read_references(facts: &Facts<'_>) -> ReferenceData {
    let mut data = ReferenceData::default();
    collect_usages(facts, &mut data);
    collect_undefined_footnotes(facts, &mut data);
    collect_undefined(facts, &mut data);
    collect_definitions(facts, &mut data);
    data
}

fn collect_usages(facts: &Facts<'_>, data: &mut ReferenceData) {
    let mut add = |shortcut: bool, label: &str, start: usize, end: usize| {
        add_usage(facts, data, shortcut, label, (start, end));
    };
    let usages = facts.tree.of([
        Tag::Link,
        Tag::Image,
        Tag::FootnoteReference,
        Tag::TaskListMarker,
    ]);
    for (_, node) in usages {
        match &node.kind {
            Kind::Link { link, label, .. } | Kind::Image { link, label, .. } => match link {
                LinkKind::Reference | LinkKind::Collapsed => {
                    add(false, label, node.start, node.end);
                }
                LinkKind::Shortcut => add(true, label, node.start, node.end),
                _ => {}
            },
            Kind::FootnoteReference { label } => {
                add(true, &format!("^{label}"), node.start, node.end);
            }
            Kind::TaskListMarker { checked: true } => add(
                true,
                facts.source.text[node.start..node.end].trim_matches(['[', ']']),
                node.start,
                node.end,
            ),
            _ => {}
        }
    }
}

struct Bracket {
    cell: Option<u32>,
    end: usize,
}

fn brackets(facts: &Facts<'_>) -> Vec<Bracket> {
    let text = &facts.source.text;
    let mut read_to = 0;
    let mut found = Vec::new();
    for (id, node) in facts.tree.of(Tag::Text) {
        let is_escaped = node.start > read_to && text[..node.start].ends_with('\\');
        read_to = node.end;
        if matches!(&text[node.start..node.end], "[" | "![" | "]")
            && !is_escaped
            && !facts.tree.inside(id, Tag::CodeBlock)
        {
            let cell = facts
                .tree
                .ancestors(id)
                .find(|(_, node)| matches!(node.kind, Kind::TableCell));
            found.push(Bracket {
                cell: cell.map(|(cell, _)| cell),
                end: node.end,
            });
        }
    }
    found
}

fn holds(facts: &Facts<'_>, needle: &str) -> bool {
    memmem::find(facts.source.text.as_bytes(), needle.as_bytes()).is_some()
}

fn collect_undefined_footnotes(facts: &Facts<'_>, data: &mut ReferenceData) {
    if !holds(facts, "[^") {
        return;
    }
    for pair in brackets(facts).windows(2) {
        let start = pair[0].end - 1;
        let end = pair[1].end;
        let label = facts.source.text[start..end]
            .strip_prefix('[')
            .and_then(|text| text.strip_suffix(']'))
            .filter(|label| label.len() > 1 && label.starts_with('^'))
            .filter(|label| !label.contains(['[', ']']) && !label.contains(char::is_whitespace));
        if let Some(label) = label
            && pair[0].cell == pair[1].cell
        {
            add_usage(facts, data, true, label, (start, end));
            data.undefined_footnotes.insert(normalize_label(label));
        }
    }
}

fn collect_undefined(facts: &Facts<'_>, data: &mut ReferenceData) {
    let mut add = |shortcut: bool, label: &str, start: usize, end: usize| {
        add_usage(facts, data, shortcut, label, (start, end));
    };
    for reference in &facts.tree.undefined_references {
        let (start, end) = (reference.start, reference.end);
        let span = &facts.source.text[start..end];
        let open = start + usize::from(span.starts_with('!'));
        let Some(split) = trailing_label(span).map(|s| start + s) else {
            continue;
        };
        let first_end = if split > open { split } else { end };
        let first = valid_label_text(facts, open + 1, first_end.saturating_sub(1));
        match reference.link {
            LinkKind::Shortcut | LinkKind::Collapsed => {
                if let Some(text) = first {
                    let is_shortcut = reference.link == LinkKind::Shortcut || split == open;
                    add(is_shortcut, &text, start, end);
                }
            }
            _ => {
                let second = valid_label_text(facts, split + 1, end - 1);
                match (first, second) {
                    (Some(_), Some(text)) => add(false, &text, start, end),
                    (None, Some(text)) => add(true, &text, split, end),
                    _ => {}
                }
            }
        }
    }
}

fn collect_definitions(facts: &Facts<'_>, data: &mut ReferenceData) {
    if !holds(facts, "]:") {
        return;
    }
    let mut known = facts.no_lines();
    let mut definitions: Vec<(usize, String)> = Vec::new();
    let mut add = |start: usize, label: &str| {
        let line = facts.source.line_of(start);
        known.add(line, line);
        definitions.push((line, normalize_label(label)));
    };
    for definition in &facts.tree.definitions {
        add(definition.start, &definition.label);
    }
    for (_, node) in facts.tree.of(Tag::FootnoteDefinition) {
        if let Kind::FootnoteDefinition { label } = &node.kind {
            add(node.start, &format!("^{label}"));
        }
    }
    let defined = facts.definition_lines();
    let after_marks = LazyCell::new(|| {
        let items = facts.lists().iter().flat_map(|list| &list.items);
        let mut ends: HashMap<usize, usize> = HashMap::new();
        for item in items {
            let end = ends.entry(item.line).or_default();
            *end = item.value.1.max(*end);
        }
        ends
    });
    let unread = facts
        .source
        .body_lines()
        .filter(|&line| defined.has(line) && !known.has(line));
    definitions.extend(unread.filter_map(|line| {
        let (start, end) = facts.source.line_range(line);
        let start = after_marks.get(&line).map_or(start, |value| value + 1);
        let (label, _) = definition_label(after_quotes(&facts.source.text[start..end]))?;
        Some((line, normalize_label(label)))
    }));
    definitions.sort_by_key(|&(line, _)| line);
    for (line, label) in definitions {
        if data.definitions.contains_key(&label) {
            data.duplicates.push((label, line));
        } else {
            data.definitions.insert(label, line);
        }
    }
}

fn trailing_label(span: &str) -> Option<usize> {
    if !span.ends_with(']') {
        return None;
    }
    let bytes = span.as_bytes();
    let mut depth = 0i32;
    let mut index = bytes.len();
    while index > 0 {
        index -= 1;
        let escaped = index > 0 && bytes[index - 1] == b'\\';
        match bytes[index] {
            b']' if !escaped => depth += 1,
            b'[' if !escaped => {
                depth -= 1;
                if depth == 0 {
                    return Some(index);
                }
            }
            _ => {}
        }
    }
    None
}

fn valid_label_text(facts: &Facts<'_>, start: usize, end: usize) -> Option<String> {
    let source = facts.source.text.as_str();
    let mut pieces: Vec<(usize, usize, Cow<'_, str>)> = Vec::new();
    let mut verbatim_until = 0;
    for (_, node) in facts.tree.between(start, end) {
        if node.start < verbatim_until {
            continue;
        }
        let written = &source[node.start..node.end];
        let piece = match &node.kind {
            Kind::SoftBreak | Kind::HardBreak => Cow::Borrowed("\n"),
            Kind::Code
            | Kind::InlineHtml
            | Kind::Math { .. }
            | Kind::Link {
                link: LinkKind::Autolink | LinkKind::Email,
                ..
            } => {
                verbatim_until = node.end;
                Cow::Borrowed(written)
            }
            Kind::Text => {
                let mut kept = written.chars();
                if source[..node.start].ends_with('\\') {
                    kept.next();
                }
                let kept = kept.as_str();
                if memchr(b'&', kept.as_bytes()).is_some() {
                    ENTITY.replace_all(kept, "")
                } else {
                    Cow::Borrowed(kept)
                }
            }
            _ => continue,
        };
        pieces.push((node.start, node.end, piece));
    }
    pieces.sort_by_key(|piece| piece.0);
    let markers =
        |from: usize, to: usize| source[from..to].chars().filter(|c| matches!(c, '*' | '_'));
    let mut text = String::new();
    let mut at = start;
    for (piece_start, piece_end, piece) in pieces {
        text.extend(markers(at, piece_start));
        text.push_str(&piece);
        at = at.max(piece_end);
    }
    text.extend(markers(at, end));
    let text = text.trim();
    (!text.is_empty() && !text.contains(']')).then(|| text.to_owned())
}

fn read_definition_lines(facts: &Facts<'_>) -> LineSet {
    let mut defined = facts.no_lines();
    for definition in &facts.tree.definitions {
        let last = definition.end.saturating_sub(1).max(definition.start);
        defined.add(
            facts.source.line_of(definition.start),
            facts.source.line_of(last),
        );
    }
    let written = facts.block_lines(WRITTEN);
    for index in facts.source.body_lines().filter(|&line| !written.has(line)) {
        let line = facts.source.line(index);
        let text = after_quotes(line)
            .trim_start_matches(|c: char| c.is_ascii_digit())
            .trim_start_matches(['-', '*', '+', '.', ')'])
            .trim_start();
        if !text.is_empty() && !is_blank_line(line) {
            defined.add(index, index);
        }
    }
    defined
}

impl Facts<'_> {
    pub fn references(&self) -> &ReferenceData {
        self.references.get_or_init(|| read_references(self))
    }

    pub fn definition_lines(&self) -> &LineSet {
        self.definition_lines
            .get_or_init(|| read_definition_lines(self))
    }
}
