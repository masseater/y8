use std::borrow::Cow;

use memchr::memchr2;
use y8_core::{Document, Kind, Kinds, Tag, Tree};

use crate::facts::{Facts, is_comment, utf16_len, without_markup};
use crate::rule::{Options, Report, Rule, RuleMeta, rule};

rule!(Md036, "MD036", "Emphasis used instead of a heading");

rule!(Md037, "MD037", "Spaces inside emphasis markers");

rule!(Md049, "MD049", "Emphasis style");

rule!(Md050, "MD050", "Strong style");

pub const RULES: &[&dyn Rule] = &[&Md036, &Md037, &Md049, &Md050];

fn holds_emphasis(text: &str) -> bool {
    memchr2(b'*', b'_', text.as_bytes()).is_some()
}

fn emphasis_paragraphs<'a>(
    tree: &Tree,
    source: &'a str,
    punctuation: &str,
) -> Vec<(usize, &'a str)> {
    let is_meaningful = |kind: &Kind, text: &str| match kind {
        Kind::InlineHtml => false,
        Kind::Text | Kind::SoftBreak => !text.trim().is_empty(),
        _ => true,
    };
    tree.children(0)
        .filter(|(_, block)| matches!(block.kind, Kind::Paragraph))
        .filter_map(|(paragraph, _)| {
            let mut meaningful = tree
                .children(paragraph)
                .filter(|(_, node)| is_meaningful(&node.kind, &source[node.start..node.end]));
            let (id, node) = meaningful.next()?;
            let marker = match node.kind {
                Kind::Strong => 2,
                Kind::Emphasis => 1,
                _ => return None,
            };
            let (_, inner) = tree.only_child(id)?;
            let text = &source[node.start + marker..node.end - marker];
            (meaningful.next().is_none()
                && matches!(inner.kind, Kind::Text)
                && !text.contains('\n')
                && !text.ends_with(|c| punctuation.contains(c)))
            .then_some((node.start, text))
        })
        .collect()
}

impl Rule for Md036 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let punctuation: Cow<'_, str> = match options.get("punctuation") {
            None => Cow::Borrowed(".,;:!?。，；：！？"),
            Some(serde_json::Value::String(written)) => Cow::Borrowed(written),
            Some(other) => Cow::Owned(other.to_string()),
        };
        for (start, text) in emphasis_paragraphs(facts.tree, &facts.source.text, &punctuation) {
            report.context(facts.source.line_of(start), text, false, false);
        }
        for (_, node) in facts.tree.children(0) {
            let html = &facts.source.text[node.start..node.end];
            if !matches!(node.kind, Kind::HtmlBlock) || !holds_emphasis(html) || is_comment(html) {
                continue;
            }
            let (reduced, map) = without_markup(html);
            if !holds_emphasis(&reduced) {
                continue;
            }
            let Document { source, tree } = Document::fragment(reduced);
            for (start, text) in emphasis_paragraphs(&tree, &source.text, &punctuation) {
                let line = facts.source.line_of(node.start + map[start]);
                report.context(line, text, false, false);
            }
        }
    }
}

const STYLED: Kinds = Kinds::of([
    Tag::Emphasis,
    Tag::Strong,
    Tag::Strikethrough,
    Tag::Link,
    Tag::Image,
]);

struct MarkerRun {
    parent: u32,
    at: usize,
    length: usize,
    marker: u8,
}

fn text_segments(facts: &Facts<'_>) -> Vec<(u32, usize, usize)> {
    let verbatim = Kinds::of([Tag::HtmlBlock, Tag::CodeBlock]);
    let mut segments: Vec<(u32, usize, usize)> = Vec::new();
    for (_, node) in facts.tree.of(Tag::Text) {
        let Some(parent) = node.parent.filter(|_| !node.above.meets(verbatim)) else {
            continue;
        };
        match segments.last_mut() {
            Some(last) if last.0 == parent && last.2 == node.start => last.2 = node.end,
            _ => segments.push((parent, node.start, node.end)),
        }
    }
    segments
}

fn marker_runs(
    facts: &Facts<'_>,
    (parent, start, end): (u32, usize, usize),
    runs: &mut Vec<MarkerRun>,
) {
    let bytes = &facts.source.text.as_bytes()[..end];
    let known = runs.len();
    let mut count = 0;
    let mut is_whole = false;
    let mut from = start;
    while let Some(found) = bytes.get(from..).and_then(|rest| memchr2(b'*', b'_', rest)) {
        let first = from + found;
        let marker = bytes[first];
        let run = bytes[first..].iter();
        let after = first + run.take_while(|&&byte| byte == marker).count();
        let at = first + usize::from(first > 0 && bytes[first - 1] == b'\\');
        let length = after - at;
        if (1..=3).contains(&length) {
            count += 1;
            is_whole = at == start && after == end;
            if !facts.verbatim().hold(at) {
                runs.push(MarkerRun {
                    parent,
                    at,
                    length,
                    marker,
                });
            }
        }
        from = at + length.max(1);
    }
    if STYLED.has(facts.tree.node(parent).kind.tag()) && !(count == 1 && is_whole) {
        runs.truncate(known);
    }
}

fn space_after_marker(facts: &Facts<'_>, report: &mut Report, run: &MarkerRun) {
    let line = facts.source.line_of(run.at);
    let start = run.at + run.length;
    let after = &facts.sanitized()[start..facts.source.line_range(line).1];
    let text = after.trim_start();
    let space = after.len() - text.len();
    let Some(first) = text.chars().next().filter(|_| space > 0) else {
        return;
    };
    let shown = &after[..space + first.len_utf8()];
    let marker = &facts.source.text[run.at..start];
    report
        .add(line)
        .context(format!("{marker}{shown}"))
        .range(facts.column_of(start), utf16_len(shown) - 1)
        .replace(start, start + space, "");
}

fn space_before_marker(facts: &Facts<'_>, report: &mut Report, run: &MarkerRun) {
    let line = facts.source.line_of(run.at);
    let before = &facts.sanitized()[facts.source.line_range(line).0..run.at];
    let text = before.trim_end();
    let space = before.len() - text.len();
    let Some(last) = text.chars().next_back().filter(|_| space > 0) else {
        return;
    };
    let shown = &before[text.len() - last.len_utf8()..];
    let marker = &facts.source.text[run.at..run.at + run.length];
    let length = utf16_len(shown) - 1;
    report
        .add(line)
        .context(format!("{shown}{marker}"))
        .range(facts.column_of(run.at) - length, length)
        .replace(run.at - space, run.at, "");
}

impl Rule for Md037 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        let mut runs = Vec::new();
        for segment in text_segments(facts) {
            marker_runs(facts, segment, &mut runs);
        }
        runs.sort_by_key(|run| run.parent);
        for runs in runs.chunk_by(|a, b| a.parent == b.parent) {
            for (marker, length) in (*b"_*")
                .into_iter()
                .flat_map(|marker| (1..=3).map(move |length| (marker, length)))
            {
                let mut same = runs
                    .iter()
                    .filter(|run| run.marker == marker && run.length == length);
                while let (Some(open), Some(close)) = (same.next(), same.next()) {
                    space_after_marker(facts, report, open);
                    space_before_marker(facts, report, close);
                }
            }
        }
    }
}

fn emphasis_style(facts: &Facts<'_>, report: &mut Report, strong: bool, configured: &str) {
    let mut style = if configured.is_empty() {
        "consistent"
    } else {
        configured
    };
    let (kind, width) = if strong {
        (Tag::Strong, 2)
    } else {
        (Tag::Emphasis, 1)
    };
    for (_, node) in facts.tree.of(kind) {
        let Some(first) = facts.source.text[node.start..].chars().next() else {
            continue;
        };
        let markup = if first == '*' {
            "asterisk"
        } else {
            "underscore"
        };
        if style == "consistent" {
            style = markup;
        }
        if style == markup {
            continue;
        }
        let intraword = |c: Option<char>| c.is_some_and(|c| c.is_ascii_alphanumeric() || c == '_');
        let before = facts.source.text[..node.start]
            .chars()
            .next_back()
            .filter(|&c| c != '\n');
        let after = facts.source.text[node.end..]
            .chars()
            .next()
            .filter(|&c| c != '\n');
        if style == "underscore" && (intraword(before) || intraword(after)) {
            continue;
        }
        let marker = if style == "asterisk" { "*" } else { "_" }.repeat(width);
        let inner = &facts.source.text[node.start + width..node.end - width];
        for start in [node.start, node.end - width] {
            report
                .add(facts.source.line_of(start))
                .detail(format!("Expected: {style}; Actual: {markup}"))
                .range(facts.column_of(start), width)
                .replace(node.start, node.end, format!("{marker}{inner}{marker}"))
                .keeping_meaning();
        }
    }
}

impl Rule for Md049 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        emphasis_style(facts, report, false, options.str("style", "consistent"));
    }
}

impl Rule for Md050 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        emphasis_style(facts, report, true, options.str("style", "consistent"));
    }
}
