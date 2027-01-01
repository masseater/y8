use std::cell::LazyCell;
use std::collections::HashMap;

use memchr::memchr;
use y8_core::{Kind, Kinds, Tag};

use crate::facts::{
    Facts, HtmlTag, Spans, code_spans, holds_autolink, literal_autolinks, utf16_len,
};
use crate::rule::{Options, Report, Rule, RuleMeta, rule};

rule!(Md034, "MD034", "Bare URL used");

pub const RULES: &[&dyn Rule] = &[&Md034];

const LEAVES: Kinds = Kinds::of([Tag::Paragraph, Tag::Heading, Tag::TableCell]);

const LINKED: Kinds = Kinds::of([Tag::Link, Tag::Image, Tag::HtmlBlock, Tag::CodeBlock]);

fn is_void(name: &str) -> bool {
    matches!(
        name.to_lowercase().as_str(),
        "area"
            | "base"
            | "br"
            | "col"
            | "embed"
            | "hr"
            | "img"
            | "input"
            | "link"
            | "meta"
            | "source"
            | "track"
            | "wbr"
    )
}

fn plain_segments(facts: &Facts<'_>, children: &[(u32, u32)]) -> Vec<(usize, usize)> {
    let mut open: Vec<&str> = Vec::new();
    let mut segments: Vec<(usize, usize)> = Vec::new();
    for &(_, child) in children {
        let node = facts.tree.node(child);
        let text = &facts.source.text[node.start..node.end];
        if matches!(node.kind, Kind::InlineHtml) {
            let Some(tag) = HtmlTag::read(node.start, text, false) else {
                continue;
            };
            if !tag.close {
                if !text.ends_with("/>") && !is_void(tag.name) {
                    open.push(tag.name);
                }
            } else if let Some(at) = open
                .iter()
                .rposition(|name| name.eq_ignore_ascii_case(tag.name))
            {
                open.truncate(at);
            }
        } else if open.is_empty() {
            match segments.last_mut() {
                Some(last) if last.1 == node.start => last.1 = node.end,
                _ => segments.push((node.start, node.end)),
            }
        }
    }
    segments
}

struct Labels {
    leaf: (usize, usize),
    code: Spans,
    open: Spans,
}

impl Labels {
    fn new(facts: &Facts<'_>, (start, end): (usize, usize)) -> Self {
        let text = &facts.source.text;
        let leaf = (start, end);
        if memchr(b'[', &text.as_bytes()[start..end]).is_none() {
            return Self {
                leaf,
                code: Spans::default(),
                open: Spans::default(),
            };
        }
        let code = code_spans(&text[start..end]).map(|(s, e)| (start + s, start + e));
        let code = Spans::new(code.collect());
        let verbatim = &facts.verbatim();
        let mut open = Vec::new();
        let mut depth = 0usize;
        let mut opened = start;
        let mut at = start;
        while at < end {
            if let Some(after) = code.end_of(at).or_else(|| verbatim.end_of(at)) {
                at = after;
                continue;
            }
            match text.as_bytes()[at] {
                b'\\' => at += 1,
                b'[' => {
                    depth += 1;
                    if depth == 1 {
                        opened = at + 1;
                    }
                }
                b']' if depth > 0 => {
                    depth -= 1;
                    if depth == 0 {
                        open.push((opened, at + 1));
                    }
                }
                _ => {}
            }
            at += 1;
        }
        if depth > 0 {
            open.push((opened, end + 1));
        }
        Self {
            leaf,
            code,
            open: Spans::new(open),
        }
    }

    fn is_open_at(&self, facts: &Facts<'_>, at: usize) -> bool {
        if self.code.hold(at) {
            Self::new(facts, (self.leaf.0, at)).open.hold(at)
        } else {
            self.open.hold(at)
        }
    }
}

impl Rule for Md034 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        let text = &facts.source.text;
        if !holds_autolink(text.as_bytes()) {
            return;
        }
        let mut children: Vec<(u32, u32)> = facts
            .tree
            .of([Tag::Text, Tag::InlineHtml])
            .filter(|(_, node)| !node.above.meets(LINKED))
            .filter_map(|(id, node)| Some((node.parent?, id)))
            .collect();
        children.sort_by_key(|&(parent, _)| parent);
        let mut labels = HashMap::new();
        for children in children.chunk_by(|a, b| a.0 == b.0) {
            let parent = children[0].0;
            let leaf = LazyCell::new(|| {
                let leaf = std::iter::once((parent, facts.tree.node(parent)))
                    .chain(facts.tree.ancestors(parent))
                    .find(|(_, n)| LEAVES.has(n.kind.tag()));
                let (_, leaf) = leaf.unwrap_or_else(|| (parent, facts.tree.node(parent)));
                (leaf.start, leaf.end)
            });
            for (start, end) in plain_segments(facts, children) {
                for (s, e) in literal_autolinks(text, start, end, |at| {
                    labels
                        .entry(*leaf)
                        .or_insert_with(|| Labels::new(facts, *leaf))
                        .is_open_at(facts, at)
                }) {
                    let is_marked = text[..s].ends_with('<') && text[e..].starts_with('>');
                    if is_marked || facts.math().hold(s) {
                        continue;
                    }
                    let url = &text[s..e];
                    let finding = report.context(facts.source.line_of(s), url, false, false);
                    finding.range(facts.column_of(s), utf16_len(url));
                    if !url.to_lowercase().starts_with("www.") {
                        finding.replace(s, e, format!("<{url}>"));
                    }
                }
            }
        }
    }
}
