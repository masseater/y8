use memchr::memchr;
use vpa_lintframe::languages::markdown::{Kind, LinkKind, Node, Tag};

use super::Facts;

pub struct Link<'doc> {
    pub id: u32,
    pub node: &'doc Node,
    pub label: (usize, usize),
    pub resource: Option<Resource>,
}

pub struct Resource {
    pub destination: (usize, usize),
    pub has_title: bool,
}

fn find_unescaped(text: &str, is_end: impl Fn(u8) -> bool) -> Option<usize> {
    let mut is_escaped = false;
    text.bytes().position(|byte| {
        let ends = !is_escaped && is_end(byte);
        is_escaped = !is_escaped && byte == b'\\';
        ends
    })
}

fn between_angles(text: &str) -> Option<&str> {
    let inner = text.strip_prefix('<')?;
    find_unescaped(inner, |byte| byte == b'>').map(|end| &inner[..end])
}

fn read_resource(text: &str, from: usize, end: usize) -> Option<Resource> {
    let written = text[from..end].strip_prefix('(')?.strip_suffix(')')?;
    let written = written.trim_start_matches([' ', '\t', '\n']);
    let start = end - 1 - written.len();
    let (destination, rest) = between_angles(written).map_or_else(
        || {
            let blank = find_unescaped(written, |byte| matches!(byte, b' ' | b'\t' | b'\n'));
            let length = blank.unwrap_or(written.len());
            ((start, start + length), &written[length..])
        },
        |inner| {
            let first = start + 1;
            (
                (first, first + inner.len()),
                &written[inner.len() + "<>".len()..],
            )
        },
    );
    Some(Resource {
        destination,
        has_title: !rest.trim().is_empty(),
    })
}

pub fn defined_destination(definition: &str) -> Option<&str> {
    let colon = find_unescaped(definition, |byte| byte == b']')?;
    let rest = definition[colon..].strip_prefix("]:")?.trim_start();
    between_angles(rest).or_else(|| rest.split_whitespace().next())
}

pub fn unescape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = memchr(b'\\', rest.as_bytes()) {
        out.push_str(&rest[..at]);
        rest = &rest[at + 1..];
        let escaped = rest.chars().next().filter(char::is_ascii_punctuation);
        out.push(escaped.unwrap_or('\\'));
        rest = &rest[escaped.map_or(0, char::len_utf8)..];
    }
    out.push_str(rest);
    out
}

fn read_link<'doc>(facts: &Facts<'doc>, id: u32, node: &'doc Node) -> Option<Link<'doc>> {
    let (Kind::Link { link, .. } | Kind::Image { link, .. }) = node.kind else {
        return None;
    };
    if matches!(link, LinkKind::Autolink | LinkKind::Email) || facts.math().hold(node.start) {
        return None;
    }
    let text = &facts.source.text;
    let opening = if text[node.start..].starts_with('!') {
        "!["
    } else {
        "["
    };
    let start = node.start + opening.len();
    let last = facts.tree.children(id).last();
    let inside = last.map_or(start, |(_, child)| child.end);
    let end = inside + memchr(b']', &text.as_bytes()[inside..node.end])?;
    Some(Link {
        id,
        node,
        label: (start, end),
        resource: (link == LinkKind::Inline)
            .then(|| read_resource(text, end + 1, node.end))
            .flatten(),
    })
}

impl<'doc> Facts<'doc> {
    pub fn links(&self) -> &[Link<'doc>] {
        self.links.get_or_init(|| {
            self.tree
                .of([Tag::Link, Tag::Image])
                .filter_map(|(id, node)| read_link(self, id, node))
                .collect()
        })
    }

    pub fn link(&self, id: u32) -> Option<&Link<'doc>> {
        let links = self.links();
        let at = links.binary_search_by_key(&id, |link| link.id).ok()?;
        Some(&links[at])
    }
}
