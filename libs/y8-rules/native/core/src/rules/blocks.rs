use super::common::{blank_line_above, blank_line_below, is_blank_at, lines_of};
use super::headings::{content_start, rule};
use y8_core::{CodeBlock, Context, Kind, Report, Rule, RuleMeta, Tag, after_quotes};

rule!(
    Md014,
    ["MD014", "commands-show-output"],
    "Dollar signs used before commands without showing output",
    ["code"]
);
rule!(
    Md031,
    ["MD031", "blanks-around-fences"],
    "Fenced code blocks should be surrounded by blank lines",
    ["code", "blank_lines"]
);
rule!(
    Md040,
    ["MD040", "fenced-code-language"],
    "Fenced code blocks should have a language specified",
    ["code", "language"]
);
rule!(
    Md046,
    ["MD046", "code-block-style"],
    "Code block style",
    ["code"]
);
rule!(
    Md048,
    ["MD048", "code-fence-style"],
    "Code fence style",
    ["code"]
);

#[must_use]
pub fn code_blocks<'c>(ctx: &Context<'c>) -> &'c [CodeBlock<'c>] {
    ctx.cache
        .code_blocks
        .get_or_init(|| compute_code_blocks(ctx))
}

fn code_indented_lines(ctx: &Context<'_>, start: usize, end: usize) -> (usize, usize) {
    let first = ctx.source.line_of(start);
    let mut last = ctx.source.line_of(end.saturating_sub(1).max(start));
    while last > first && ctx.source.line(last).trim().is_empty() {
        last -= 1;
    }
    (first, last)
}

fn fence_closed(ctx: &Context<'_>, start: usize, last: usize) -> bool {
    let open_line = ctx.source.line_of(start);
    if last == open_line {
        return false;
    }
    let opener = ctx.source.text[start..].trim_start();
    let fence_char = opener.chars().next().unwrap_or('`');
    let fence_len = opener.len() - opener.trim_start_matches(fence_char).len();
    let closing = ctx.source.line(last);
    let trimmed = after_quotes(closing).trim_end();
    trimmed.len() >= fence_len && trimmed.chars().all(|c| c == fence_char)
}

fn compute_code_blocks<'a>(ctx: &Context<'a>) -> Vec<CodeBlock<'a>> {
    ctx.tree
        .of(Tag::CodeBlock)
        .filter_map(|(id, node)| match node.kind {
            Kind::CodeBlock { fenced: true, .. } => {
                let (first, last) = lines_of(ctx.source, node);
                let closed = fence_closed(ctx, node.start, last);
                let content_last = if closed { last.saturating_sub(1) } else { last };
                Some(CodeBlock {
                    id,
                    node,
                    fenced: true,
                    first,
                    last,
                    content: (first + 1, content_last),
                })
            }
            Kind::CodeBlock { fenced: false, .. } => {
                let (first, last) = code_indented_lines(ctx, node.start, node.end);
                Some(CodeBlock {
                    id,
                    node,
                    fenced: false,
                    first,
                    last,
                    content: (first, last),
                })
            }
            _ => None,
        })
        .collect()
}

#[must_use]
pub fn fence_text<'a>(ctx: &'a Context<'_>, block: &CodeBlock<'_>) -> &'a str {
    let (_, end) = ctx.source.line_range(block.first);
    let start = ctx.source.text[block.node.start..end]
        .find(['`', '~'])
        .map_or(block.node.start, |p| block.node.start + p);
    &ctx.source.text[start..end]
}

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
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        for block in code_blocks(ctx) {
            let fence_indent = if block.fenced {
                block.node.start - content_start(ctx, block.id, block.first).min(block.node.start)
            } else {
                4
            };
            let written = (block.content.0..=block.content.1).filter_map(|line| {
                let (line_start, line_end) = ctx.source.line_range(line);
                let container = content_start(ctx, block.id, line)
                    .max(line_start)
                    .min(line_end);
                let rest = &ctx.source.text[container..line_end];
                let strip = rest.len() - rest.trim_start_matches(' ').len();
                let start = container + strip.min(fence_indent);
                (start < line_end).then(|| (line, start, &ctx.source.text[start..line_end]))
            });
            let commands: Option<Vec<Command<'_>>> = written
                .map(|(line, start, text)| Command::new(line, start, text))
                .collect();
            for command in commands.unwrap_or_default() {
                let dollar = command.start + command.lead;
                let column = ctx.source.column_of(command.start) + command.lead;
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
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let include_lists = ctx.bool_option("list_items", true);
        for block in code_blocks(ctx).iter().filter(|b| b.fenced) {
            if !include_lists && ctx.tree.inside(block.id, Tag::List) {
                continue;
            }
            blank_line_above(ctx, report, block.first);
            if !is_blank_at(ctx, block.last) {
                blank_line_below(ctx, report, block.last);
            }
        }
    }
}

impl Rule for Md040 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let allowed = ctx.strings_option("allowed_languages").unwrap_or_default();
        let language_only = ctx.bool_option("language_only", false);
        for block in code_blocks(ctx).iter().filter(|b| b.fenced) {
            let text = fence_text(ctx, block);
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
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let mut expected = ctx.str_option("style", "consistent");
        for block in code_blocks(ctx) {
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
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let mut expected = ctx.str_option("style", "consistent");
        for block in code_blocks(ctx).iter().filter(|b| b.fenced) {
            let style = if fence_text(ctx, block).starts_with('~') {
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
