use regex::Regex;
use serde::Deserialize;
use vpa_lintframe::languages::markdown::{Kind, LinkKind, Tag};

use crate::facts::{CodeSpan, Facts, Spans, bare_urls, html_text_runs, utf16_len};
use crate::options::compiled;
use crate::rule::{Builtin, Report, Rule, rule};

rule!(
    Md044,
    "MD044",
    "Proper names should have the correct capitalization",
    {
        names: ProperNames = ProperNames::default(),
        code_blocks: bool = true,
        html_elements: bool = true,
    }
);

pub const RULES: &[Builtin] = &[Builtin::of::<Md044>()];

fn push_lines(
    facts: &Facts<'_>,
    segments: &mut Vec<(usize, usize, bool)>,
    start: usize,
    end: usize,
) {
    let mut at = start;
    for piece in facts.source.text[start..end].split('\n') {
        if !piece.is_empty() {
            segments.push((at, at + piece.len(), !piece.trim_start().starts_with('<')));
        }
        at += piece.len() + 1;
    }
}

fn segments(facts: &Facts<'_>, code: bool, html: bool) -> Vec<(usize, usize, bool)> {
    let mut segments = Vec::new();
    for (id, node) in facts.tree.iter() {
        match node.kind {
            Kind::Text => {
                let in_autolink = facts.tree.inside(id, Tag::Link)
                    && facts.tree.ancestors(id).any(|(_, n)| {
                        matches!(
                            n.kind,
                            Kind::Link {
                                link: LinkKind::Autolink | LinkKind::Email,
                                ..
                            }
                        )
                    });
                if !in_autolink && !facts.tree.inside(id, [Tag::CodeBlock, Tag::HtmlBlock]) {
                    push_lines(facts, &mut segments, node.start, node.end);
                }
            }
            Kind::Code if code => {
                let (start, end) = CodeSpan::read(&facts.source.text, node).content;
                push_lines(facts, &mut segments, start, end);
            }
            Kind::InlineHtml if html => push_lines(facts, &mut segments, node.start, node.end),
            Kind::HtmlBlock if !html => {
                for (start, end) in html_text_runs(&facts.source.text[node.start..node.end]) {
                    push_lines(facts, &mut segments, node.start + start, node.start + end);
                }
            }
            Kind::HtmlBlock => {
                let (first, last) = facts.lines_of(node);
                for line in first..=last {
                    let (line_start, line_end) = facts.source.line_range(line);
                    let start = line_start.max(node.start);
                    let end = line_end.min(node.end);
                    if start < end {
                        segments.push((
                            start,
                            end,
                            !facts.source.text[start..end].trim_start().starts_with('<'),
                        ));
                    }
                }
            }
            _ => {}
        }
    }
    if code {
        for block in facts.code_blocks() {
            for line in block.content.0..=block.content.1 {
                let (line_start, line_end) = facts.source.line_range(line);
                let start = line_start.max(block.node.start);
                if start < line_end {
                    segments.push((start, line_end, true));
                }
            }
        }
    }
    segments
}

fn locale_compare(a: &str, b: &str) -> std::cmp::Ordering {
    a.to_lowercase().cmp(&b.to_lowercase()).then_with(|| {
        a.chars().zip(b.chars()).find(|(x, y)| x != y).map_or(
            std::cmp::Ordering::Equal,
            |(x, _)| {
                if x.is_lowercase() {
                    std::cmp::Ordering::Less
                } else {
                    std::cmp::Ordering::Greater
                }
            },
        )
    })
}

struct ProperName {
    name: String,
    pattern: Regex,
}

impl ProperName {
    fn read(name: String) -> Result<Self, String> {
        let is_word = |c: char| c.is_ascii_alphanumeric() || c == '_';
        let before = if name.starts_with(is_word) {
            r"(?-u:\b)_*"
        } else {
            ""
        };
        let after = if name.ends_with(is_word) {
            r"_*(?-u:\b)"
        } else {
            ""
        };
        let pattern = compiled(&format!("{before}({}){after}", regex::escape(&name)), true)?;
        Ok(Self { name, pattern })
    }
}

#[derive(Default, Deserialize)]
#[serde(try_from = "Vec<String>")]
struct ProperNames(Vec<ProperName>);

impl TryFrom<Vec<String>> for ProperNames {
    type Error = String;

    fn try_from(mut names: Vec<String>) -> Result<Self, String> {
        names.sort_by(|a, b| {
            b.chars()
                .count()
                .cmp(&a.chars().count())
                .then_with(|| locale_compare(a, b))
        });
        let names = names.into_iter().map(ProperName::read);
        names.collect::<Result<_, _>>().map(Self)
    }
}

impl Rule for Md044 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        let ProperNames(names) = &self.names;
        if names.is_empty() {
            return;
        }
        let segments = segments(facts, self.code_blocks, self.html_elements);
        let runs = facts.text_runs();
        let urls = segments
            .iter()
            .filter(|s| s.2)
            .map(|&(start, end, _)| (start, end))
            .chain(runs.iter().map(|run| (run.start, run.end)))
            .flat_map(|(start, end)| {
                bare_urls(&facts.source.text[start..end])
                    .into_iter()
                    .map(move |(s, e)| (start + s, start + e))
            })
            .collect();
        let math = &facts.math();
        let mut read = Spans::new(urls);
        for ProperName { name, pattern } in names {
            let mut matched = Vec::new();
            for &(start, end, _) in &segments {
                let text = &facts.source.text[start..end];
                for caps in pattern.captures_iter(text) {
                    let Some(found) = caps.get(1) else { continue };
                    let range = (start + found.start(), start + found.end());
                    if !names.iter().any(|known| known.name == found.as_str())
                        && !math.overlap(range.0, range.1)
                        && !read.overlap(range.0, range.1)
                    {
                        report
                            .add(facts.source.line_of(range.0))
                            .detail(format!("Expected: {name}; Actual: {}", found.as_str()))
                            .range(facts.column_of(range.0), utf16_len(found.as_str()))
                            .replace(range.0, range.1, name.as_str());
                    }
                    matched.push(range);
                }
            }
            read.add(matched);
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use crate::apply_fixes::{calls, fixed};

    #[test]
    fn a_name_in_a_url_is_left_as_it_is() {
        for url in [
            "http://a.b/~github/c",
            r"http://a.b/c\_d/github",
            "http://a.b/?c=d&amp;github",
            "http://a.b/[github",
        ] {
            assert_eq!(
                fixed(
                    &calls(&[("MD044", json!({ "names": ["GitHub"] }))]),
                    &format!("github {url} github\n")
                ),
                Some(format!("GitHub {url} GitHub\n"))
            );
        }
    }
}
