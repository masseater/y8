use std::collections::{HashMap, HashSet};

use memchr::memchr;
use y8_core::{Kind, Tag};

use crate::facts::{Facts, LineSet, Spans, columns_after, is_blank_line, utf16_len};
use crate::rule::{Options, Report, Rule, RuleMeta, rule};

rule!(Md009, "MD009", "Trailing spaces");

rule!(Md010, "MD010", "Hard tabs");

rule!(Md012, "MD012", "Multiple consecutive blank lines");

rule!(
    Md047,
    "MD047",
    "Files should end with a single newline character"
);

pub const RULES: &[&dyn Rule] = &[&Md009, &Md010, &Md012, &Md047];

fn code_content_lines(facts: &Facts<'_>) -> LineSet {
    let mut lines = facts.no_lines();
    for block in facts.code_blocks() {
        let (first, mut last) = block.content;
        while !block.fenced && last + 1 < facts.source.line_count() {
            let next = facts.source.line(last + 1);
            if !next.trim().is_empty() || !(next.starts_with("    ") || next.starts_with('\t')) {
                break;
            }
            last += 1;
        }
        lines.add(first, last);
    }
    lines
}

fn lines_of_items(facts: &Facts<'_>) -> LineSet {
    let mut lines = facts.no_lines();
    for (id, node) in facts.tree.of(Tag::List) {
        let (first, last) = facts.lines_of(node);
        lines.add(first, last);
        for (_, item) in facts.tree.children(id) {
            let (first, last) = facts.lines_of(item);
            let empty = (first + 1..=last)
                .rev()
                .take_while(|&line| facts.masked_line(line).trim().is_empty())
                .count();
            if empty > 0 {
                lines.remove(last + 1 - empty, last);
            }
        }
    }
    lines
}

fn continued_lines(facts: &Facts<'_>, kind: Tag) -> LineSet {
    let mut lines = facts.no_lines();
    for (_, node) in facts.tree.of(kind) {
        let (first, last) = facts.lines_of(node);
        if last > first {
            lines.add(first, last - 1);
        }
    }
    lines
}

impl Rule for Md009 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let br_spaces = options.uint("br_spaces", 2) as usize;
        let include_code = options.bool("code_blocks", false);
        let list_empty = options.bool("list_item_empty_lines", false);
        let strict = options.bool("strict", false);
        let code = (!include_code).then(|| code_content_lines(facts));
        let items = list_empty.then(|| lines_of_items(facts));
        let continued = strict.then(|| {
            (
                continued_lines(facts, Tag::Paragraph),
                continued_lines(facts, Tag::Code),
            )
        });
        let expected = if br_spaces < 2 { 0 } else { br_spaces };
        let mut breaks = facts.no_lines();
        for (_, node) in facts.tree.of(Tag::HardBreak) {
            let line = facts.source.line_of(node.start);
            breaks.add(line, line);
        }
        for index in facts.source.body_lines() {
            let line = facts.masked_line(index);
            if line.as_bytes().last().is_none_or(u8::is_ascii_graphic)
                || code.as_ref().is_some_and(|code| code.has(index))
                || items.as_ref().is_some_and(|items| items.has(index))
            {
                continue;
            }
            let text = line.trim_end();
            let trailing = utf16_len(&line[text.len()..]);
            let is_allowed = expected == trailing
                && continued
                    .as_ref()
                    .is_none_or(|(paragraphs, codes)| paragraphs.has(index) && !codes.has(index));
            if trailing == 0 || is_allowed {
                continue;
            }
            let or_none = if expected == 0 { "" } else { "0 or " };
            let end = facts.source.line_range(index).1;
            let kept = if breaks.has(index) { expected } else { 0 };
            report
                .add(index)
                .detail(format!("Expected: {or_none}{expected}; Actual: {trailing}"))
                .range(utf16_len(text) + 1, trailing)
                .replace(end - (line.len() - text.len()), end, " ".repeat(kept))
                .keeping_meaning();
        }
    }
}

fn indentation_ends(facts: &Facts<'_>) -> HashMap<usize, usize> {
    let mut ends = HashMap::new();
    for item in facts.lists().iter().flat_map(|list| &list.items) {
        let end = facts.after_indentation(item.value.1 + 1);
        ends.entry(item.line)
            .and_modify(|last: &mut usize| *last = end.max(*last))
            .or_insert(end);
    }
    for (block, _) in facts.tree.of([Tag::CodeBlock, Tag::HtmlBlock]) {
        let mut in_block = HashMap::new();
        for (_, node) in facts.tree.children(block) {
            let (first, last) = facts.lines_of(node);
            for line in first..=last {
                let start = facts.source.line_range(line).0.max(node.start);
                let end = facts.after_indentation(start);
                let is_like_fence = ["```", "~~~"]
                    .iter()
                    .any(|fence| facts.source.text[end..].starts_with(fence));
                let written = if is_like_fence { end } else { start };
                in_block.entry(line).or_insert(written);
            }
        }
        ends.extend(in_block);
    }
    ends
}

impl Rule for Md010 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        if memchr(b'\t', facts.source.text.as_bytes()).is_none() {
            return;
        }
        let include_code = options
            .get("code_blocks")
            .is_none_or(|v| v.as_bool().unwrap_or(true));
        let spaces_per_tab =
            usize::try_from(options.uint("spaces_per_tab", 1)).unwrap_or(usize::MAX);
        let ignore_languages: HashSet<String> = options
            .strings("ignore_code_languages")
            .unwrap_or_default()
            .into_iter()
            .map(|l| l.to_lowercase())
            .collect();
        let mut excluded = Vec::new();
        for block in facts.code_blocks() {
            let is_ignored = match &block.node.kind {
                Kind::CodeBlock { fenced: true, info } if !ignore_languages.is_empty() => {
                    let language = info.split_whitespace().next().unwrap_or("");
                    ignore_languages.contains(&language.to_lowercase())
                }
                _ => false,
            };
            let (first, last) = block.content;
            if (!include_code || is_ignored) && first <= last {
                excluded.push((
                    facts.source.line_range(first).0,
                    facts.source.line_range(last).1,
                ));
            }
        }
        if !include_code {
            let spans = facts.tree.of(Tag::Code);
            excluded.extend(spans.map(|(_, node)| (node.start, node.end)));
        }
        let excluded = Spans::new(excluded);
        let indentation_ends = indentation_ends(facts);
        let code = facts.code_lines();
        for index in facts.source.body_lines() {
            let line = facts.masked_line(index);
            let line_start = facts.source.line_range(index).0;
            let mut at = 0;
            let mut columns = 0;
            let mut column = 1;
            while let Some(found) = line[at..].find('\t') {
                let start = at + found;
                columns = columns_after(columns, &line[at..start]);
                column += utf16_len(&line[at..start]);
                let length = line[start..].len() - line[start..].trim_start_matches('\t').len();
                let place = line_start + start;
                if !excluded.overlap(place, place + length) {
                    let indenting = indentation_ends
                        .get(&index)
                        .copied()
                        .unwrap_or_else(|| facts.after_indentation(line_start))
                        .saturating_sub(place)
                        .min(length);
                    let filled = columns_after(columns, &line[start..][..indenting]) - columns;
                    let is_trailing = line[start..].trim().is_empty() && !code.has(index);
                    let (from, spaces) = if is_trailing {
                        (line.trim_end().len(), 0)
                    } else {
                        (start, filled + (length - indenting) * spaces_per_tab)
                    };
                    let finding = report
                        .add(index)
                        .detail(format!("Column: {column}"))
                        .range(column, length)
                        .replace(line_start + from, place + length, " ".repeat(spaces));
                    if is_trailing {
                        finding.keeping_meaning();
                    }
                }
                at = start + length;
                columns = columns_after(columns, &line[start..at]);
                column += length;
            }
        }
    }
}

impl Rule for Md012 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let maximum = options.uint("maximum", 1);
        let code = facts.code_lines();
        let mut count = 0u64;
        for index in facts.source.body_lines() {
            if !facts.masked_line(index).trim_start().is_empty() || code.has(index) {
                count = 0;
                continue;
            }
            count += 1;
            if maximum < count {
                report
                    .expected(index, &maximum, &count)
                    .map(|finding| finding.delete_line(facts.source, index).keeping_meaning());
            }
        }
    }
}

impl Rule for Md047 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        let last = facts.source.line_count() - 1;
        let line = facts.masked_line(last);
        if !is_blank_line(line) {
            let end = facts.source.text.len();
            report
                .add(last)
                .range(utf16_len(line), 1)
                .replace(end, end, "\n");
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use crate::apply_fixes::{calls, defaults, fixed};

    #[test]
    fn a_tab_that_indents_becomes_spaces_up_to_its_tab_stop() {
        for (names, written, expected) in [
            (
                &["MD010"][..],
                "- a\n\t- b\n\t\t- c\n",
                "- a\n    - b\n        - c\n",
            ),
            (
                &["MD010", "MD007"],
                "- a\n\t- b\n\t\t- c\n",
                "- a\n  - b\n    - c\n",
            ),
            (
                &["MD010", "MD030"],
                "1.\ta\n\n\tmore\n\n2.\tb\n",
                "1. a\n\n   more\n\n2. b\n",
            ),
            (&["MD010"], ">\t- a\n>\t- b\n", ">   - a\n>   - b\n"),
            (&["MD010"], "a\tb\n\n\t\tc\td\n", "a b\n\n     c d\n"),
            (&["MD010"], "a\t\t\nb \t\n", "a\nb\n"),
            (&["MD010"], "a  \t\nb\t  \nc\n", "a\nb  \nc\n"),
            (&["MD010"], "```\na\t\n```\n", "```\na \n```\n"),
            (
                &["MD010"],
                "```md\n- a\n\t```\n\tb\n```\n",
                "```md\n- a\n    ```\n b\n```\n",
            ),
            (
                &["MD010"],
                "- a\n\n\t```make\n\tall:\n\t\techo\n\t```\n",
                "- a\n\n    ```make\n    all:\n     echo\n    ```\n",
            ),
            (
                &["MD010"],
                "<ul>\n\t<li>\n\t\ta\n</ul>\n",
                "<ul>\n <li>\n  a\n</ul>\n",
            ),
        ] {
            assert_eq!(
                fixed(&defaults(names), written).as_deref(),
                Some(expected),
                "{names:?} {written:?}"
            );
        }
    }

    #[test]
    fn a_line_break_of_spaces_stays() {
        for (br_spaces, written, expected) in [
            (2, "a    \nb   \n", "a  \nb\n"),
            (3, "a    \nb  \n", "a   \nb\n"),
            (0, "a  \nb  \n", "a  \nb\n"),
        ] {
            assert_eq!(
                fixed(
                    &calls(&[("MD009", json!({ "br_spaces": br_spaces }))]),
                    written
                )
                .as_deref(),
                Some(expected),
                "{br_spaces}"
            );
        }
    }
}
