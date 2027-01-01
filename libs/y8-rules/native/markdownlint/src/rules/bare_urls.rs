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

fn closed_tags(facts: &Facts<'_>, children: &[(u32, u32)], closed: &mut Vec<(usize, usize)>) {
    let mut open: Vec<(&str, usize)> = Vec::new();
    for &(_, child) in children {
        let node = facts.tree.node(child);
        let written = &facts.source.text[node.start..node.end];
        let Some(tag) = matches!(node.kind, Kind::InlineHtml)
            .then(|| HtmlTag::read(node.start, written, false))
            .flatten()
        else {
            continue;
        };
        if !tag.close {
            open.push((tag.name, node.start));
        } else if let Some(at) = open
            .iter()
            .rposition(|(name, _)| name.eq_ignore_ascii_case(tag.name))
        {
            closed.push((open[at].1, node.end));
            open.truncate(at);
        }
    }
}

fn plain_segments(
    facts: &Facts<'_>,
    children: &[(u32, u32)],
    closed: &Spans,
) -> Vec<(usize, usize)> {
    let mut segments: Vec<(usize, usize)> = Vec::new();
    for &(_, child) in children {
        let node = facts.tree.node(child);
        if matches!(node.kind, Kind::InlineHtml) || closed.hold(node.start) {
            continue;
        }
        match segments.last_mut() {
            Some(last) if matches!(&facts.source.text[last.1..node.start], "" | "\\") => {
                last.1 = node.end;
            }
            _ => segments.push((node.start, node.end)),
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
        let mut closed = Vec::new();
        for children in children.chunk_by(|a, b| a.0 == b.0) {
            closed_tags(facts, children, &mut closed);
        }
        let closed = Spans::new(closed);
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
            for (start, end) in plain_segments(facts, children, &closed) {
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

#[cfg(test)]
mod tests {
    use crate::apply_fixes::{defaults, fixed, found};

    #[test]
    fn a_url_goes_on_after_an_escape() {
        for (text, url) in [
            (r"http://a.b/c\_d_e", r"http://a.b/c\_d_e"),
            (r"http://a.b/c\\d", r"http://a.b/c\\d"),
            (r"http://a.b\[", r"http://a.b\["),
            (r"http://a.b/\*", r"http://a.b/\"),
            (r"http://a.b *c*\_d", "http://a.b"),
        ] {
            assert_eq!(
                fixed(&defaults(&["MD034"]), text),
                Some(text.replacen(url, &format!("<{url}>"), 1))
            );
        }
    }

    #[test]
    fn only_a_tag_that_is_closed_holds_the_urls_after_it() {
        for (text, columns) in [
            ("<b>http://a.b</b> http://c.d\n", &[19][..]),
            ("<b>http://a.b\n", &[4]),
            ("<b/>http://a.b\n", &[5]),
            ("<b><b>http://a.b</b>\n", &[]),
            ("<i><b>http://a.b</i>http://c.d</b>\n", &[21]),
            ("</b>http://a.b<b>\n", &[5]),
            ("<b>*http://a.b*</b>\n", &[]),
            ("*<b>http://a.b*</b>\n", &[5]),
            ("<a><b>http://a.b</a>http://c.d</b>\n", &[21]),
            ("<a></b>http://a.b</a>http://c.d\n", &[22]),
        ] {
            let found = found(&defaults(&["MD034"]), text);
            let places: Vec<_> = found[0].iter().filter_map(|one| one.column).collect();
            assert_eq!(places, columns, "{text:?}");
        }
    }
}
