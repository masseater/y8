use std::sync::LazyLock;

use regex::Regex;
use y8_core::{Kind, Tag};

use crate::facts::{Facts, LineSet, bare_urls, utf16_len};
use crate::rule::{Options, Report, Rule, RuleMeta, rule};

rule!(Md013, "MD013", "Line length");

pub const RULES: &[&dyn Rule] = &[&Md013];

static NOT_WRAPPABLE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(?:[#>\s]*\s)?\S*$").expect("md013"));

static LAST_RUN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[^\t\n\x0C\r ]*$").expect("md013"));

fn lines_of_links_only(facts: &Facts<'_>, touches_long: impl Fn(usize, usize) -> bool) -> LineSet {
    let mut links = facts.block_lines([Tag::Link, Tag::Image]);
    let mut data = facts.no_lines();
    let add = |lines: &mut LineSet, start: usize, end: usize| {
        lines.add(facts.source.line_of(start), facts.source.line_of(end - 1));
    };
    for run in facts.text_runs() {
        if !touches_long(run.start, run.end)
            || facts.tree.inside(
                run.id,
                [Tag::Link, Tag::Image, Tag::CodeBlock, Tag::HtmlBlock],
            )
        {
            continue;
        }
        let urls = bare_urls(&facts.source.text[run.start..run.end]);
        for &(start, end) in &urls {
            add(&mut links, run.start + start, run.start + end);
        }
        let mut around = facts.tree.ancestors(run.id).map(|(_, node)| &node.kind);
        let paragraph = around
            .find(|kind| **kind != Kind::Strikethrough)
            .is_some_and(|kind| matches!(kind, Kind::Paragraph | Kind::ListItem));
        if !paragraph {
            continue;
        }
        let mut at = run.start;
        for (start, end) in urls
            .iter()
            .map(|&(start, end)| (run.start + start, run.start + end))
            .chain([(run.end, run.end)])
        {
            if start > at {
                add(&mut data, at, start);
            }
            at = end;
        }
    }
    for line in facts.source.body_lines().filter(|&line| data.has(line)) {
        links.remove(line, line);
    }
    links
}

impl Rule for Md013 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let line_length = options.uint("line_length", 80) as usize;
        let heading_length = options.uint("heading_line_length", line_length as u64) as usize;
        let code_length = options.uint("code_block_line_length", line_length as u64) as usize;
        let strict = options.bool("strict", false);
        let stern = options.bool("stern", false);
        let include_code = options.bool("code_blocks", true);
        let include_tables = options.bool("tables", true);
        let include_headings = options.bool("headings", true);
        let shortest = [line_length, heading_length, code_length]
            .into_iter()
            .filter(|&m| m > 0)
            .min()
            .unwrap_or(0);
        let long: Vec<bool> = (0..facts.source.line_count())
            .map(|index| shortest > 0 && facts.masked_line(index).len() >= shortest)
            .collect();
        if !facts.source.body_lines().any(|index| long[index]) {
            return;
        }
        let touches_long = |start: usize, end: usize| {
            (facts.source.line_of(start)..=facts.source.line_of(end.saturating_sub(1).max(start)))
                .any(|line| long[line])
        };
        let headings = facts.block_lines(Tag::Heading);
        let tables = facts.block_lines(Tag::Table);
        let links = lines_of_links_only(facts, touches_long);
        let definitions = facts.definition_lines();
        let footnotes = facts.block_lines(Tag::FootnoteDefinition);
        for index in facts.source.body_lines() {
            if !long[index] {
                continue;
            }
            let line = facts.masked_line(index);
            let is_heading = headings.has(index);
            let in_code = facts.code_lines().has(index);
            let in_table = tables.has(index);
            let max = if in_code {
                code_length
            } else if is_heading {
                heading_length
            } else {
                line_length
            };
            let text_len = if strict || stern {
                utf16_len(line)
            } else {
                utf16_len(&LAST_RUN.replace(line, "#"))
            };
            let length = utf16_len(line);
            if max > 0
                && (include_code || !in_code)
                && (include_tables || !in_table)
                && (include_headings || !is_heading)
                && !definitions.has(index)
                && !footnotes.has(index)
                && (strict || ((!stern || !NOT_WRAPPABLE.is_match(line)) && !links.has(index)))
                && text_len > max
            {
                report
                    .expected(index, &max, &length)
                    .map(|f| f.range(max + 1, length - max));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use crate::apply_fixes::{calls, found};

    #[test]
    fn only_a_line_of_nothing_but_a_link_may_be_long() {
        for (text, is_long) in [
            ("- http://a.b/long/long/long\n", false),
            ("- http://a.b/~long/long/long\n", false),
            (r"- http://a.b/long\_/long\_/long", false),
            ("[long long](http://a.b/long)\n", false),
            ("~~long long long~~ [a](b)\n", true),
            ("~~long long long [a](b)~~\n", true),
            ("long long long [a](b)\n", true),
        ] {
            let options = json!({ "line_length": 10, "stern": true });
            let found = found(&calls(&[("MD013", options)]), text);
            assert_eq!(!found[0].is_empty(), is_long, "{text:?}");
        }
    }
}
