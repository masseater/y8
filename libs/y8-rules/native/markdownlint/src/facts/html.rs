use memchr::memchr;
use y8_core::{Kind, Tag};

use super::code::code_spans;
use super::comments::{comments, is_comment};
use super::{Facts, Spans};

pub struct HtmlTag<'a> {
    pub start: usize,
    pub text: &'a str,
    pub name: &'a str,
    pub close: bool,
    pub in_table: bool,
}

impl<'text> HtmlTag<'text> {
    pub fn read(start: usize, text: &'text str, in_table: bool) -> Option<Self> {
        let inner = text.strip_prefix('<')?;
        let first = inner.chars().next().filter(|c| !matches!(c, '!' | '>'))?;
        let rest = &inner[first.len_utf8()..];
        let after =
            rest.trim_start_matches(|c: char| !c.is_whitespace() && !matches!(c, '/' | '>'));
        let raw = &inner[..inner.len() - after.len()];
        let name = raw.strip_prefix('/').unwrap_or(raw);
        Some(Self {
            start,
            text,
            name,
            close: name.len() < raw.len(),
            in_table,
        })
    }
}

fn after_name(
    text: &str,
    opens: impl Fn(char) -> bool,
    goes_on: impl Fn(char) -> bool,
) -> Option<&str> {
    text.starts_with(opens)
        .then(|| text[1..].trim_start_matches(goes_on))
}

fn after_value(text: &str) -> Option<&str> {
    let quote = text.chars().next()?;
    if matches!(quote, '"' | '\'') {
        return text[1..].split_once(quote).map(|(_, rest)| rest);
    }
    let rest = text.trim_start_matches(|c: char| {
        !c.is_whitespace() && !matches!(c, '"' | '\'' | '=' | '<' | '>' | '`' | '/')
    });
    (rest.len() < text.len()).then_some(rest)
}

fn tag_length(text: &str) -> Option<usize> {
    let inner = text.strip_prefix('<')?;
    let closing = inner.starts_with('/');
    let name = inner.strip_prefix('/').unwrap_or(inner);
    let mut rest = after_name(
        name,
        |c| c.is_ascii_alphabetic(),
        |c| c.is_ascii_alphanumeric() || c == '-',
    )?;
    loop {
        let next = rest.trim_start();
        let closed = next
            .strip_prefix('>')
            .or_else(|| next.strip_prefix("/>").filter(|_| !closing));
        if let Some(after) = closed {
            return Some(text.len() - after.len());
        }
        if closing || next.len() == rest.len() {
            return None;
        }
        rest = after_name(
            next,
            |c| c.is_ascii_alphabetic() || matches!(c, '_' | ':'),
            |c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | ':' | '-'),
        )?;
        if let Some(value) = rest.trim_start().strip_prefix('=') {
            rest = after_value(value.trim_start())?;
        }
    }
}

fn written_tags(text: &str) -> impl Iterator<Item = (usize, usize)> {
    let mut at = 0;
    std::iter::from_fn(move || {
        loop {
            let start = at + memchr(b'<', &text.as_bytes()[at..])?;
            at = start + 1;
            if let Some(length) = tag_length(&text[start..]) {
                at = start + length;
                return Some((start, at));
            }
        }
    })
}

pub fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let ends_value = |c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '>');
    tag.char_indices()
        .filter(|(_, c)| c.is_whitespace())
        .find_map(|(at, space)| {
            let (written, rest) = tag[at + space.len_utf8()..].split_at_checked(name.len())?;
            if !written.eq_ignore_ascii_case(name) {
                return None;
            }
            let value = rest.trim_start().strip_prefix('=')?.trim_start();
            let value = value.strip_prefix(['"', '\'']).unwrap_or(value);
            value.split(ends_value).next()
        })
}

fn read_html_tags<'a>(facts: &Facts<'a>) -> Vec<HtmlTag<'a>> {
    let source = facts.source;
    let mut tags = Vec::new();
    for (id, node) in facts.tree.of([Tag::InlineHtml, Tag::HtmlBlock]) {
        let text = &source.text[node.start..node.end];
        if matches!(node.kind, Kind::InlineHtml) {
            if tag_length(text) == Some(text.len()) && !facts.math().hold(node.start) {
                tags.extend(HtmlTag::read(
                    node.start,
                    text,
                    facts.tree.inside(id, Tag::Table),
                ));
            }
        } else if !is_comment(text) {
            let hidden = Spans::new(code_spans(text).chain(comments(text)).collect());
            tags.extend(
                written_tags(text)
                    .filter(|&(start, _)| !hidden.hold(start))
                    .filter_map(|(start, end)| {
                        HtmlTag::read(node.start + start, &text[start..end], false)
                    }),
            );
        }
    }
    tags.sort_by_key(|tag| tag.start);
    tags
}

pub fn without_markup(text: &str) -> (String, Vec<usize>) {
    let mut reduced = String::with_capacity(text.len());
    let mut map = Vec::with_capacity(text.len() + 1);
    let mut skip = vec![false; text.len()];
    for (start, end) in comments(text).chain(written_tags(text)) {
        skip[start..end].fill(true);
    }
    let mut line_start = true;
    for (index, ch) in text.char_indices() {
        if skip[index] || (line_start && (ch == ' ' || ch == '\t')) {
            continue;
        }
        line_start = ch == '\n';
        reduced.push(ch);
        map.extend(std::iter::repeat_n(index, ch.len_utf8()));
    }
    map.push(text.len());
    (reduced, map)
}

pub fn html_text_runs(text: &str) -> Vec<(usize, usize)> {
    let mut covered: Vec<(usize, usize)> = comments(text).chain(written_tags(text)).collect();
    covered.sort_unstable();
    let mut runs = Vec::new();
    let mut at = 0;
    for (start, end) in covered {
        if start > at {
            runs.push((at, start));
        }
        at = at.max(end);
    }
    if at < text.len() {
        runs.push((at, text.len()));
    }
    runs
}

impl<'doc> Facts<'doc> {
    pub fn html_tags(&self) -> &[HtmlTag<'doc>] {
        self.html_tags.get_or_init(|| read_html_tags(self))
    }
}
