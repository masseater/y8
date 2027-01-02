use serde::Deserialize;
use vpa_lintframe::languages::markdown::Tag;

use super::layout::{blank_line_above, blank_line_below};
use crate::facts::{CodeSpan, Facts, utf16_len};
use crate::rule::{Builtin, Kept, Report, Rule, rule};

rule!(
    Md014,
    "MD014",
    "Dollar signs used before commands without showing output"
);

rule!(
    Md031,
    "MD031",
    "Fenced code blocks should be surrounded by blank lines",
    { list_items: bool = true }
);

rule!(Md038, "MD038", "Spaces inside code span elements");

rule!(
    Md040,
    "MD040",
    "Fenced code blocks should have a language specified",
    {
        allowed_languages: Vec<String> = Vec::new(),
        language_only: bool = false,
    }
);

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
enum BlockStyle {
    Consistent,
    Fenced,
    Indented,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
enum FenceStyle {
    Consistent,
    Backtick,
    Tilde,
}

rule!(Md046, "MD046", "Code block style", {
    style: BlockStyle = BlockStyle::Consistent,
});

rule!(Md048, "MD048", "Code fence style", {
    style: FenceStyle = FenceStyle::Consistent,
});

pub const RULES: &[Builtin] = &[
    Builtin::of::<Md014>(),
    Builtin::of::<Md031>(),
    Builtin::of::<Md038>(),
    Builtin::of::<Md040>(),
    Builtin::of::<Md046>(),
    Builtin::of::<Md048>(),
];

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
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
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
                    .context(command.line, command.text)
                    .range(column, command.length)
                    .replace(dollar, dollar + command.length, "");
            }
        }
    }
}

impl Rule for Md031 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        for block in facts.code_blocks().iter().filter(|b| b.fenced) {
            if !self.list_items && facts.tree.inside(block.id, Tag::List) {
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
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        for (_, node) in facts.tree.of(Tag::Code) {
            let full = &facts.source.text[node.start..node.end];
            let span = CodeSpan::read(&facts.source.text, node);
            let padded = span.is_padded();
            let (data_start, data_end) = span.content;
            let data = &facts.source.text[data_start..data_end];
            if data.trim().is_empty() && !padded {
                continue;
            }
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
                    .context_keeping(
                        facts.source.line_of(at),
                        &full.replace('\n', " "),
                        if at_start { Kept::Head } else { Kept::Tail },
                    )
                    .range(facts.column_of(start), length)
                    .replace(start, end, "")
                    .keeping_meaning();
            }
        }
    }
}

impl Rule for Md040 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        let allowed = &self.allowed_languages;
        for block in facts.code_blocks().iter().filter(|b| b.fenced) {
            let text = facts.fence_text(block);
            let fence_char = text.chars().next().unwrap_or('`');
            let info_text = text.trim_start_matches(fence_char).trim();
            let mut words = info_text.splitn(2, [' ', '\t']);
            let info = words.next().unwrap_or("");
            let meta = words.next().map_or("", str::trim);
            if info.is_empty() {
                report.context(block.first, text);
            } else if !allowed.is_empty() && !allowed.iter().any(|a| a == info) {
                report
                    .add(block.first)
                    .detail(format!("\"{info}\" is not allowed"));
            }
            if self.language_only && !meta.is_empty() {
                report.add(block.first).detail(format!(
                    "Info string contains more than language: \"{text}\""
                ));
            }
        }
    }
}

impl Rule for Md046 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        let mut expected = match self.style {
            BlockStyle::Consistent => None,
            BlockStyle::Fenced => Some("fenced"),
            BlockStyle::Indented => Some("indented"),
        };
        for block in facts.code_blocks() {
            let style = if block.fenced { "fenced" } else { "indented" };
            report.expected(block.first, *expected.get_or_insert(style), style);
        }
    }
}

impl Rule for Md048 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        let mut expected = match self.style {
            FenceStyle::Consistent => None,
            FenceStyle::Backtick => Some("backtick"),
            FenceStyle::Tilde => Some("tilde"),
        };
        for block in facts.code_blocks().iter().filter(|b| b.fenced) {
            let style = if facts.fence_text(block).starts_with('~') {
                "tilde"
            } else {
                "backtick"
            };
            report.expected(block.first, *expected.get_or_insert(style), style);
        }
    }
}
