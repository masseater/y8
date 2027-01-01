use y8_core::Tag;

use super::blank_lines::{blank_line_above, blank_line_below};
use crate::facts::{Facts, utf16_len};
use crate::rule::{Options, Report, Rule, RuleMeta, rule};

rule!(
    Md014,
    "MD014",
    "Dollar signs used before commands without showing output"
);

rule!(
    Md031,
    "MD031",
    "Fenced code blocks should be surrounded by blank lines"
);

rule!(Md038, "MD038", "Spaces inside code span elements");

rule!(
    Md040,
    "MD040",
    "Fenced code blocks should have a language specified"
);

rule!(Md046, "MD046", "Code block style");

rule!(Md048, "MD048", "Code fence style");

pub const RULES: &[&dyn Rule] = &[&Md014, &Md031, &Md038, &Md040, &Md046, &Md048];

struct Command<'a> {
    line: usize,
    text: &'a str,
    start: usize,
    lead: usize,
    length: usize,
}

impl<'a> Command<'a> {
    fn new(line: usize, start: usize, text: &'a str) -> Option<Self> {
        let prompt = text.trim_start();
        let command = prompt.strip_prefix('$')?.trim_start();
        let length = prompt.len() - command.len();
        (length > 1).then(|| Self {
            line,
            text,
            start,
            lead: text.len() - prompt.len(),
            length,
        })
    }
}

impl Rule for Md014 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for block in facts.code_blocks() {
            let fence_indent = if block.fenced {
                block.node.start
                    - facts
                        .content_start(block.id, block.first)
                        .min(block.node.start)
            } else {
                4
            };
            let written = (block.content.0..=block.content.1).filter_map(|line| {
                let (line_start, line_end) = facts.source.line_range(line);
                let container = facts
                    .content_start(block.id, line)
                    .max(line_start)
                    .min(line_end);
                let rest = &facts.source.text[container..line_end];
                let strip = rest.len() - rest.trim_start_matches(' ').len();
                let start = container + strip.min(fence_indent);
                (start < line_end).then(|| (line, start, &facts.source.text[start..line_end]))
            });
            let commands: Option<Vec<Command<'_>>> = written
                .map(|(line, start, text)| Command::new(line, start, text))
                .collect();
            for command in commands.unwrap_or_default() {
                let dollar = command.start + command.lead;
                let column = facts.column_of(command.start) + command.lead;
                report
                    .context(command.line, command.text, false, false)
                    .range(column, command.length)
                    .replace(dollar, dollar + command.length, "");
            }
        }
    }
}

impl Rule for Md031 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let include_lists = options.bool("list_items", true);
        for block in facts.code_blocks().iter().filter(|b| b.fenced) {
            if !include_lists && facts.tree.inside(block.id, Tag::List) {
                continue;
            }
            blank_line_above(facts, report, block.first);
            if !facts.is_blank_at(block.last) {
                blank_line_below(facts, report, block.last);
            }
        }
    }
}

impl Rule for Md038 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for (_, node) in facts.tree.of(Tag::Code) {
            let full = &facts.source.text[node.start..node.end];
            let ticks = full.len() - full.trim_start_matches('`').len();
            let inner_start = node.start + ticks;
            let inner_end = node.end - ticks;
            let inner = &facts.source.text[inner_start..inner_end];
            let is_space = |c: char| c == ' ' || c == '\n';
            let padded = inner.len() >= 2
                && inner.starts_with(is_space)
                && inner.ends_with(is_space)
                && !inner.chars().all(is_space);
            let (data_start, data_end) = if padded {
                (inner_start + 1, inner_end - 1)
            } else {
                (inner_start, inner_end)
            };
            if data_start >= data_end || inner.trim().is_empty() && !padded {
                continue;
            }
            let data = &facts.source.text[data_start..data_end];
            let start_data = data.split('\n').next().unwrap_or("");
            let end_data = data.rsplit('\n').next().unwrap_or("");
            let start_ws = start_data.len() - start_data.trim_start().len();
            let start_backtick = start_data[start_ws..].starts_with('`');
            let start_count = if start_ws < start_data.len() {
                let kept = start_data[..start_ws].chars().next_back();
                start_ws
                    - kept
                        .filter(|_| start_backtick && !padded)
                        .map_or(0, char::len_utf8)
            } else {
                0
            };
            let end_ws = end_data.len() - end_data.trim_end().len();
            let end_backtick = end_data[..end_data.len() - end_ws].ends_with('`');
            let end_count = if end_ws < end_data.len() {
                let kept = end_data[end_data.len() - end_ws..].chars().next();
                end_ws
                    - kept
                        .filter(|_| end_backtick && !padded)
                        .map_or(0, char::len_utf8)
            } else {
                0
            };
            let remove_padding =
                start_count > 0 && end_count > 0 && padded && !start_backtick && !end_backtick;
            let padding = usize::from(remove_padding);
            let last = data_end.saturating_sub(1).max(data_start);
            for (at_start, count, at, start, end) in [
                (
                    true,
                    start_count,
                    data_start,
                    data_start - padding,
                    data_start + start_count,
                ),
                (
                    false,
                    end_count,
                    last,
                    data_end - end_count,
                    data_end + padding,
                ),
            ] {
                if count == 0 {
                    continue;
                }
                let length = utf16_len(&facts.source.text[start..end]);
                report
                    .context(
                        facts.source.line_of(at),
                        &full.replace('\n', " "),
                        at_start,
                        !at_start,
                    )
                    .range(facts.column_of(start), length)
                    .replace(start, end, "")
                    .keeping_meaning();
            }
        }
    }
}

impl Rule for Md040 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let allowed = options.strings("allowed_languages").unwrap_or_default();
        let language_only = options.bool("language_only", false);
        for block in facts.code_blocks().iter().filter(|b| b.fenced) {
            let text = facts.fence_text(block);
            let fence_char = text.chars().next().unwrap_or('`');
            let info_text = text.trim_start_matches(fence_char).trim();
            let mut words = info_text.splitn(2, [' ', '\t']);
            let info = words.next().unwrap_or("");
            let meta = words.next().map_or("", str::trim);
            if info.is_empty() {
                report.context(block.first, text, false, false);
            } else if !allowed.is_empty() && !allowed.iter().any(|a| a == info) {
                report
                    .add(block.first)
                    .detail(format!("\"{info}\" is not allowed"));
            }
            if language_only && !meta.is_empty() {
                report.add(block.first).detail(format!(
                    "Info string contains more than language: \"{text}\""
                ));
            }
        }
    }
}

impl Rule for Md046 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let mut expected = options.str("style", "consistent");
        for block in facts.code_blocks() {
            let style = if block.fenced { "fenced" } else { "indented" };
            if expected == "consistent" {
                expected = style;
            }
            report.expected(block.first, expected, style);
        }
    }
}

impl Rule for Md048 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let mut expected = options.str("style", "consistent");
        for block in facts.code_blocks().iter().filter(|b| b.fenced) {
            let style = if facts.fence_text(block).starts_with('~') {
                "tilde"
            } else {
                "backtick"
            };
            if expected == "consistent" {
                expected = style;
            }
            report.expected(block.first, expected, style);
        }
    }
}
