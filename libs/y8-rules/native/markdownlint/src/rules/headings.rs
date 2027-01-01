use std::borrow::Cow;
use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::Value;
use y8_core::Kind;

use super::blank_lines::insert_blank_lines;
use crate::facts::{AtxLine, Facts, Heading, HeadingStyle, is_comment, utf16_len};
use crate::patterns::cached_regex;
use crate::rule::{Options, Report, Rule, RuleMeta, rule};

rule!(
    Md001,
    "MD001",
    "Heading levels should only increment by one level at a time"
);

rule!(Md003, "MD003", "Heading style");

rule!(Md018, "MD018", "No space after hash on atx style heading");

rule!(
    Md019,
    "MD019",
    "Multiple spaces after hash on atx style heading"
);

rule!(
    Md020,
    "MD020",
    "No space inside hashes on closed atx style heading"
);

rule!(
    Md021,
    "MD021",
    "Multiple spaces inside hashes on closed atx style heading"
);

rule!(
    Md022,
    "MD022",
    "Headings should be surrounded by blank lines"
);

rule!(
    Md023,
    "MD023",
    "Headings must start at the beginning of the line"
);

rule!(Md024, "MD024", "Multiple headings with the same content");

rule!(
    Md025,
    "MD025",
    "Multiple top-level headings in the same document"
);

rule!(Md026, "MD026", "Trailing punctuation in heading");

rule!(
    Md041,
    "MD041",
    "First line in a file should be a top-level heading"
);

rule!(Md043, "MD043", "Required heading structure");

pub const RULES: &[&dyn Rule] = &[
    &Md001, &Md003, &Md018, &Md019, &Md020, &Md021, &Md022, &Md023, &Md024, &Md025, &Md026, &Md041,
    &Md043,
];

impl Rule for Md001 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let mut previous = if facts.has_title(options.text("front_matter_title")) {
            1
        } else {
            u8::MAX
        };
        for heading in facts.headings() {
            if heading.level > previous {
                report.expected(
                    heading.first,
                    &format!("h{}", previous + 1),
                    &format!("h{}", heading.level),
                );
            }
            previous = heading.level;
        }
    }
}

impl Rule for Md003 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let mut style = options.str("style", "consistent").to_owned();
        for heading in facts.headings() {
            let actual = heading.style.name();
            if style == "consistent" {
                actual.clone_into(&mut style);
            }
            if actual == style {
                continue;
            }
            let h12 = heading.level <= 2;
            let with_atx = style == "setext_with_atx"
                && (h12 && heading.style == HeadingStyle::Setext
                    || !h12 && heading.style == HeadingStyle::Atx);
            let with_closed = style == "setext_with_atx_closed"
                && (h12 && heading.style == HeadingStyle::Setext
                    || !h12 && heading.style == HeadingStyle::AtxClosed);
            if with_atx || with_closed {
                continue;
            }
            let expected = match style.as_str() {
                "setext_with_atx" | "setext_with_atx_closed" if h12 => "setext",
                "setext_with_atx" => "atx",
                "setext_with_atx_closed" => "atx_closed",
                other => other,
            };
            report.expected(heading.first, expected, actual);
        }
    }
}

fn lines_with_hashes<'c>(facts: &'c Facts<'_>) -> impl Iterator<Item = (usize, &'c str)> {
    facts
        .source
        .body_lines()
        .map(|index| (index, facts.masked_line(index)))
        .filter(|&(index, line)| line.starts_with('#') && !facts.ignored_lines().has(index))
}

impl Rule for Md018 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for (index, line) in lines_with_hashes(facts) {
            let text = line.trim_start_matches('#');
            if text.is_empty()
                || text.starts_with([' ', '\t'])
                || line.trim_end().ends_with('#')
                || line.starts_with("#\u{fe0f}\u{20e3}")
            {
                continue;
            }
            let hashes = line.len() - text.len();
            let place = facts.source.line_range(index).0 + hashes;
            report
                .context(index, line.trim(), false, false)
                .range(1, hashes + 1)
                .replace(place, place, " ");
        }
    }
}

fn multiple_space(
    facts: &Facts<'_>,
    report: &mut Report,
    heading: &Heading,
    gap: impl Fn(&AtxLine) -> Option<(usize, usize)>,
    (start, end): (bool, bool),
) {
    let place = facts.tree.node(heading.id).start;
    let line_end = facts.source.line_range(heading.first).1;
    let text = &facts.sanitized()[place..line_end];
    let Some((from, to)) = gap(&AtxLine::read(text)).filter(|(from, to)| to - from > 1) else {
        return;
    };
    report
        .context(heading.first, text.trim(), start, end)
        .range(facts.column_of(place + from + 1), to - from - 1)
        .replace(place + from + 1, place + to, "");
}

const BEFORE_CONTENT: (bool, bool) = (true, false);
const AFTER_CONTENT: (bool, bool) = (false, true);

impl Rule for Md019 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for heading in facts
            .headings()
            .iter()
            .filter(|h| h.style == HeadingStyle::Atx)
        {
            multiple_space(
                facts,
                report,
                heading,
                |line| Some(line.opening_gap),
                BEFORE_CONTENT,
            );
        }
    }
}

impl Rule for Md021 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for heading in facts
            .headings()
            .iter()
            .filter(|h| h.style == HeadingStyle::AtxClosed)
        {
            multiple_space(
                facts,
                report,
                heading,
                |line| Some(line.opening_gap),
                BEFORE_CONTENT,
            );
            multiple_space(
                facts,
                report,
                heading,
                |line| line.closing_gap,
                AFTER_CONTENT,
            );
        }
    }
}

struct ClosedHeading {
    opened: usize,
    content: (usize, usize),
    escaped: bool,
    closing: usize,
    end: usize,
}

fn closed_heading(line: &str) -> Option<ClosedHeading> {
    let written = line.trim_end();
    let blanks = [' ', '\t'];
    let opened = written.len() - written.trim_start_matches('#').len();
    let start = written.len() - written[opened..].trim_start_matches(blanks).len();
    let hashes = start + written[start..].find('#').filter(|&at| at > 0)?;
    let escaped = written[..hashes].ends_with('\\');
    let closing = hashes + usize::from(escaped);
    let gap = hashes - usize::from(escaped);
    let end = written[..gap].trim_end_matches(blanks).len();
    (written[hashes..].bytes().all(|byte| byte == b'#')
        && closing < written.len()
        && start < end
        && !written[..end].ends_with('\\'))
    .then_some(ClosedHeading {
        opened,
        content: (start, end),
        escaped,
        closing,
        end: written.len(),
    })
}

impl Rule for Md020 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for (index, line) in lines_with_hashes(facts) {
            let Some(ClosedHeading {
                opened,
                content: (content_start, content_end),
                escaped,
                closing,
                end,
            }) = closed_heading(line)
            else {
                continue;
            };
            let left = content_start == opened;
            let right = escaped || content_end == closing;
            if !left && !right {
                continue;
            }
            let range = if left {
                (1, opened + 1)
            } else {
                (utf16_len(&line[..closing]), end - closing + 1)
            };
            let written = facts.source.line(index);
            let escape = if escaped { "\\# " } else { "" };
            let spaced = format!(
                "{} {} {escape}{}",
                &written[..opened],
                &written[content_start..content_end],
                &written[closing..end]
            );
            let (line_start, line_end) = facts.source.line_range(index);
            report
                .context(index, line.trim(), left, right)
                .range(range.0, range.1)
                .replace(line_start, line_end, spaced);
        }
    }
}

fn lines_setting(value: Option<&Value>, level: u8) -> i64 {
    match value {
        Some(Value::Array(items)) => items
            .get(usize::from(level) - 1)
            .and_then(Value::as_i64)
            .unwrap_or(1),
        Some(Value::Number(n)) => n.as_i64().unwrap_or(1),
        Some(Value::Bool(b)) => i64::from(*b),
        _ => 1,
    }
}

impl Rule for Md022 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let include_front = options.bool("include_front_matter", false);
        let body = facts.source.body_line;
        let blank = |line: Option<usize>| {
            line.is_none_or(|at| at < body && !include_front || facts.is_blank_at(at))
        };
        let mut check = |heading: &Heading,
                         setting: &str,
                         side: &str,
                         before: usize,
                         near: fn(usize, usize) -> Option<usize>| {
            let wanted = lines_setting(options.get(setting), heading.level);
            let Ok(wanted) = usize::try_from(wanted) else {
                return;
            };
            let actual = (0..wanted)
                .take_while(|&distance| blank(near(before, distance)))
                .count();
            if actual < wanted {
                let finding = report
                    .add(heading.first)
                    .detail(format!("Expected: {wanted}; Actual: {actual}; {side}"))
                    .context(facts.masked_line(heading.first).trim());
                insert_blank_lines(facts, finding, before, wanted - actual);
            }
        };
        for heading in facts.headings() {
            check(
                heading,
                "lines_above",
                "Above",
                heading.first,
                |before, distance| before.checked_sub(distance + 1),
            );
            check(
                heading,
                "lines_below",
                "Below",
                heading.last + 1,
                |before, distance| Some(before + distance),
            );
        }
    }
}

impl Rule for Md023 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for heading in facts.headings() {
            let node = facts.tree.node(heading.id);
            let (line_start, _) = facts.source.line_range(heading.first);
            let content = facts.content_start(heading.id, heading.first);
            if content < node.start {
                let indent = &facts.source.text[content..node.start];
                if indent.chars().all(|c| c == ' ' || c == '\t') {
                    let column = utf16_len(&facts.source.text[line_start..content]) + 1;
                    report
                        .context(heading.first, facts.masked_line(heading.first), true, false)
                        .range(column, utf16_len(indent))
                        .replace(content, node.start, "")
                        .keeping_meaning();
                }
            }
        }
    }
}

impl Rule for Md024 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let siblings = options.bool("siblings_only", false);
        let mut known: Vec<HashSet<&str>> = vec![HashSet::new(); 8];
        let mut last = 1usize;
        for heading in facts.headings() {
            let level = usize::from(heading.level);
            let slot = if siblings {
                while last < level {
                    last += 1;
                    known[last].clear();
                }
                while last > level {
                    known[last].clear();
                    last -= 1;
                }
                level
            } else {
                1
            };
            if !known[slot].insert(&heading.text) {
                report.context(heading.first, heading.text.trim(), false, false);
            }
        }
    }
}

fn first_content(facts: &Facts<'_>) -> Option<u32> {
    let (block, node) = facts.tree.children(0).find(|(_, node)| {
        !(matches!(node.kind, Kind::HtmlBlock)
            && is_comment(&facts.source.text[node.start..node.end]))
    })?;
    let first = facts.tree.definitions.first();
    first
        .is_none_or(|definition| node.start <= definition.start)
        .then_some(block)
}

impl Rule for Md025 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let level = options.uint("level", 1);
        let all = facts.headings();
        let matching: Vec<&Heading> = all
            .iter()
            .filter(|h| u64::from(h.level) == level && !facts.is_docfx_tab(h.id))
            .collect();
        let Some(first) = matching.first() else {
            return;
        };
        let title = facts.has_title(options.text("front_matter_title"));
        let top = title || first_content(facts) == Some(first.id);
        if top {
            for heading in matching.iter().skip(usize::from(!title)) {
                report.context(heading.first, &heading.text, false, false);
            }
        }
    }
}

static ENTITY_END: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"&(?:#\d+|#[xX][\da-fA-F]+|[a-zA-Z]{2,31}|blk\d{2}|emsp1[34]|frac\d{2}|sup\d|there4);$",
    )
    .expect("entity")
});

static GEMOJI_END: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r":(?:[abmovx]|[-+]1|100|1234|(?:1st|2nd|3rd)_place_medal|8ball|clock\d{1,4}|e-mail|non-potable_water|o2|t-rex|u5272|u5408|u55b6|u6307|u6708|u6709|u6e80|u7121|u7533|u7981|u7a7a|[a-z]{2,15}2?|[a-z]{1,14}(?:_[a-z\d]{1,16})+):$")
        .expect("gemoji")
});

fn heading_content_end<'a>(facts: &'a Facts<'_>, heading: &Heading) -> (usize, &'a str, usize) {
    let node = facts.tree.node(heading.id);
    let (line, start, end) = if heading.style == HeadingStyle::Setext {
        let line = if heading.last > heading.first {
            heading.last - 1
        } else {
            heading.first
        };
        let (line_start, line_end) = facts.source.line_range(line);
        let start = if line == heading.first {
            node.start
        } else {
            line_start
        };
        let text = facts.source.text[start..line_end].trim_end_matches([' ', '\t']);
        (line, start, start + text.len())
    } else {
        let (_, line_end) = facts.source.line_range(heading.first);
        let (s, e) = AtxLine::read(&facts.source.text[node.start..line_end]).content;
        (heading.first, node.start + s, node.start + e)
    };
    (line, &facts.source.text[start..end], end)
}

impl Rule for Md026 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let punctuation: Cow<'_, str> = match options.get("punctuation") {
            None => Cow::Borrowed(".,;:!。，；：！"),
            Some(Value::String(written)) => Cow::Borrowed(written),
            Some(other) => Cow::Owned(other.to_string()),
        };
        if punctuation.is_empty() {
            return;
        }
        for heading in facts.headings() {
            let (line, text, end) = heading_content_end(facts, heading);
            let kept = text.trim_end_matches(|c| punctuation.contains(c));
            if kept.len() == text.len() || ENTITY_END.is_match(text) || GEMOJI_END.is_match(text) {
                continue;
            }
            let found = &text[kept.trim_end().len()..];
            let length = utf16_len(found);
            report
                .add(line)
                .detail(format!("Punctuation: '{found}'"))
                .range(facts.column_of(end) - length, length)
                .replace(end - found.len(), end, "");
        }
    }
}

fn heading_tag(html: &str) -> Option<u64> {
    let name = html
        .trim_start()
        .strip_prefix('<')?
        .split(|c: char| c == '/' || c == '>' || c.is_whitespace())
        .next()?;
    match name.as_bytes() {
        [b'h' | b'H', level @ b'1'..=b'6'] => Some(u64::from(level - b'0')),
        _ => None,
    }
}

impl Rule for Md041 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        if facts.has_title(options.text("front_matter_title")) {
            return;
        }
        let preamble = options.bool("allow_preamble", false);
        let level = options.uint("level", 1);
        let mut untitled = |start: usize| {
            let line = facts.source.line_of(start);
            report.context(line, facts.masked_line(line), false, false);
        };
        let definitions = facts.tree.definitions.iter().map(|d| d.start);
        let first_definition = definitions.min().filter(|_| !preamble);
        for (_, node) in facts.tree.children(0) {
            if first_definition.is_some_and(|start| start < node.start) {
                break;
            }
            let html = &facts.source.text[node.start..node.end];
            let actual = match node.kind {
                Kind::HtmlBlock if is_comment(html) => continue,
                Kind::Heading { level, .. } => Some(u64::from(level)),
                Kind::HtmlBlock => heading_tag(html),
                _ => None,
            };
            if actual.is_none() && preamble {
                continue;
            }
            if actual != Some(level) {
                untitled(node.start);
            }
            return;
        }
        if let Some(start) = first_definition {
            untitled(start);
        }
    }
}

static HEADING_ITEM: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(?:[*+?]|\^+|[#%]{1,6}\s+\S.*)$").expect("md043"));

static PREFIXED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^([#%]{1,6})\s+(\S.*)$").expect("md043"));

static LOOP: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\^+$").expect("md043"));

static NOTHING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(?:\*|\^+)$").expect("md043"));

const MAX_LOOPS: i64 = 1000;

fn heading_is_expected(actual: &str, expected: &str, match_case: bool) -> bool {
    if expected.starts_with('%') {
        let (Some(a), Some(e)) = (PREFIXED.captures(actual), PREFIXED.captures(expected)) else {
            return false;
        };
        let pattern = if match_case {
            e[2].to_owned()
        } else {
            format!("(?i){}", &e[2])
        };
        return a[1].len() == e[1].len()
            && cached_regex(&format!("^(?:{pattern})$")).is_some_and(|re| re.is_match(&a[2]));
    }
    if match_case {
        actual == expected
    } else {
        actual.to_lowercase() == expected.to_lowercase()
    }
}

impl Rule for Md043 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let Some(required) = options.strings("headings") else {
            return;
        };
        let required: Vec<String> = required
            .into_iter()
            .map(|h| {
                if HEADING_ITEM.is_match(&h) {
                    h
                } else {
                    "[Invalid syntax]".to_owned()
                }
            })
            .collect();
        let match_case = options.bool("match_case", false);
        let mut i = 0usize;
        let mut loops = MAX_LOOPS;
        let mut fallback = false;
        let mut failed = false;
        let next = |i: &mut usize, skip: bool| -> String {
            loop {
                let expected = required
                    .get(*i)
                    .cloned()
                    .unwrap_or_else(|| "[No heading]".to_owned());
                *i += 1;
                if !(skip && LOOP.is_match(&expected)) {
                    return expected;
                }
            }
        };
        for heading in facts.headings() {
            let actual = format!(
                "{} {}",
                "#".repeat(usize::from(heading.level)),
                heading.text
            );
            let mut expected = next(&mut i, false);
            if expected.starts_with('^') {
                let current = i;
                let following = next(&mut i, true);
                if heading_is_expected(&actual, &following, match_case) {
                    expected = following;
                } else {
                    loops -= 1;
                    let found = (0..current.saturating_sub(1))
                        .rev()
                        .find(|&j| required[j] == expected);
                    if let Some(j) = found {
                        i = j + 1;
                        expected = next(&mut i, false);
                    } else {
                        expected = following;
                    }
                }
            }
            if loops < 0 {
                report
                    .add(heading.first)
                    .detail("Too many loops")
                    .context(format!("Limit: {MAX_LOOPS}"));
                failed = true;
                break;
            } else if expected == "*" {
                let following = next(&mut i, true);
                if !heading_is_expected(&actual, &following, match_case) {
                    fallback = true;
                    i -= 1;
                }
            } else if expected == "+" {
                fallback = true;
            } else if expected == "?" {
            } else if heading_is_expected(&actual, &expected, match_case) {
                fallback = false;
            } else if fallback {
                i -= 1;
            } else {
                report.expected(heading.first, &expected, &actual);
                failed = true;
                break;
            }
        }
        let remaining: Vec<&String> = required
            .iter()
            .skip(i)
            .filter(|h| !NOTHING.is_match(h))
            .collect();
        if !failed && let Some(first) = remaining.first() {
            report.expected(
                facts.source.line_count() - 1,
                first.as_str(),
                "[End of file]",
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::apply_fixes::{defaults, found};

    #[test]
    fn a_tab_after_a_marker_is_read_as_spaces() {
        let found = found(&defaults(&["MD023"]), "+\t# a\n");
        assert!(found[0].is_empty(), "{found:?}");
    }
}
