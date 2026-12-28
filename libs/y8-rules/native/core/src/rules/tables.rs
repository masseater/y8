use memchr::memchr2;
use unicode_width::UnicodeWidthStr;

use super::common::{blank_line_above, blank_line_below};
use super::headings::{content_start, rule};
use y8_core::{Context, Edit, Report, Row, Rule, RuleMeta, Table, Tag, after_quotes};

rule!(
    Md055,
    ["MD055", "table-pipe-style"],
    "Table pipe style",
    ["table"]
);
rule!(
    Md056,
    ["MD056", "table-column-count"],
    "Table column count",
    ["table"]
);
rule!(
    Md058,
    ["MD058", "blanks-around-tables"],
    "Tables should be surrounded by blank lines",
    ["table"]
);
rule!(
    Md060,
    ["MD060", "table-column-style"],
    "Table column style",
    ["table"]
);

const fn is_ws(byte: u8) -> bool {
    byte == b' ' || byte == b'\t'
}

#[derive(Clone, Copy)]
enum Piece {
    Divider(usize),
    Whitespace(usize, usize),
    Content,
}

fn pieces(ctx: &Context<'_>, from: usize, end: usize) -> Vec<Piece> {
    let bytes = ctx.source.text.as_bytes();
    let skip = |mut at: usize| {
        while at < end && is_ws(bytes[at]) {
            at += 1;
        }
        at
    };
    let mut at = skip(from);
    let mut pieces = Vec::new();
    while at < end {
        if bytes[at] == b'|' {
            pieces.push(Piece::Divider(at));
            at += 1;
        } else if is_ws(bytes[at]) {
            pieces.push(Piece::Whitespace(at, skip(at)));
            at = skip(at);
        } else {
            let mut last = at;
            while at < end && bytes[at] != b'|' {
                if bytes[at] == b'\\' && at + 1 < end {
                    at += 1;
                }
                if !is_ws(bytes[at]) {
                    last = at;
                }
                at += 1;
            }
            pieces.push(Piece::Content);
            if last + 1 < at {
                pieces.push(Piece::Whitespace(last + 1, at));
            }
        }
    }
    pieces
}

fn dividers(ctx: &Context<'_>, row: &Row) -> impl Iterator<Item = usize> {
    pieces(ctx, row.start, row.end)
        .into_iter()
        .filter_map(|piece| match piece {
            Piece::Divider(at) => Some(at),
            _ => None,
        })
}

fn row(ctx: &Context<'_>, line: usize, region: usize, delimiter: bool) -> Row {
    let end = ctx.source.line_range(line).1;
    let written = &ctx.source.text[region..end];
    let text = written.trim_start_matches([' ', '\t']);
    let bytes = text.as_bytes();
    let mut dividers = 0;
    let mut last = None;
    let mut at = 0;
    while let Some(found) = bytes.get(at..).and_then(|rest| memchr2(b'|', b'\\', rest)) {
        at += found;
        if bytes[at] == b'\\' {
            at += 2;
        } else {
            dividers += 1;
            last = Some(at);
            at += 1;
        }
    }
    let leading = text.starts_with('|');
    let trailing = last.is_some_and(|last| {
        text[last + 1..].trim_start_matches([' ', '\t']).is_empty() && (dividers > 1 || !leading)
    });
    Row {
        line,
        start: if delimiter { region } else { end - text.len() },
        end,
        leading,
        trailing,
        cells: dividers + usize::from(!leading) - usize::from(trailing),
    }
}

#[must_use]
pub fn tables<'c>(ctx: &Context<'c>) -> &'c [Table] {
    ctx.cache.tables.get_or_init(|| compute_tables(ctx))
}

fn compute_tables(ctx: &Context<'_>) -> Vec<Table> {
    ctx.tree
        .of(Tag::Table)
        .map(|(id, node)| {
            let first = ctx.source.line_of(node.start);
            let last = ctx
                .source
                .line_of(ctx.source.last_written(node.start, node.end));
            let last = (first + 2..=last)
                .find(|&line| after_quotes(ctx.source.line(line)).starts_with(":::"))
                .map_or(last, |line| line - 1);
            let rows = (first..=last)
                .map(|line| {
                    let region = if line == first {
                        node.start
                    } else {
                        content_start(ctx, id, line)
                    };
                    let (line_start, line_end) = ctx.source.line_range(line);
                    row(
                        ctx,
                        line,
                        region.clamp(line_start, line_end),
                        line == first + 1,
                    )
                })
                .collect();
            Table { first, last, rows }
        })
        .collect()
}

fn column(ctx: &Context<'_>, offset: usize) -> usize {
    ctx.source.column_of(offset)
}

impl Rule for Md055 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let style = ctx.str_option("style", "consistent");
        let style = if style.is_empty() {
            "consistent"
        } else {
            style
        };
        let mut expected = style;
        let mut expected_leading =
            expected != "no_leading_or_trailing" && expected != "trailing_only";
        let mut expected_trailing =
            expected != "no_leading_or_trailing" && expected != "leading_only";
        for table in tables(ctx) {
            if style == "per_table" {
                expected = "consistent";
            }
            for row in &table.rows {
                let actual = match (row.leading, row.trailing) {
                    (true, true) => "leading_and_trailing",
                    (true, false) => "leading_only",
                    (false, true) => "trailing_only",
                    (false, false) => "no_leading_or_trailing",
                };
                if expected == "consistent" {
                    expected = actual;
                    expected_leading = row.leading;
                    expected_trailing = row.trailing;
                }
                if row.leading != expected_leading {
                    let which = if expected_leading {
                        "Missing"
                    } else {
                        "Unexpected"
                    };
                    report
                        .add(row.line)
                        .detail(format!(
                            "Expected: {expected}; Actual: {actual}; {which} leading pipe"
                        ))
                        .range(column(ctx, row.start), 1);
                }
                if row.trailing != expected_trailing {
                    let which = if expected_trailing {
                        "Missing"
                    } else {
                        "Unexpected"
                    };
                    report
                        .add(row.line)
                        .detail(format!(
                            "Expected: {expected}; Actual: {actual}; {which} trailing pipe"
                        ))
                        .range(column(ctx, row.end) - 1, 1);
                }
            }
        }
    }
}

impl Rule for Md056 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        for table in tables(ctx) {
            let mut expected = 0;
            for row in &table.rows {
                let actual = row.cells;
                if expected == 0 {
                    expected = actual;
                }
                if actual == expected {
                    continue;
                }
                let end = column(ctx, row.end) - 1;
                let finding = report.add(row.line);
                if actual < expected {
                    finding
                        .detail(format!("Expected: {expected}; Actual: {actual}; Too few cells, row will be missing data"))
                        .range(end, 1);
                } else {
                    let opening = (!row.leading).then_some(row.start);
                    let cell = opening.into_iter().chain(dividers(ctx, row)).nth(expected);
                    let start = column(ctx, cell.unwrap_or(row.end));
                    finding
                        .detail(format!("Expected: {expected}; Actual: {actual}; Too many cells, extra data will be missing"))
                        .range(start, end - start + 1);
                }
            }
        }
    }
}

impl Rule for Md058 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        for table in tables(ctx) {
            blank_line_above(ctx, report, table.first);
            blank_line_below(ctx, report, table.last);
        }
    }
}

fn divider_columns(ctx: &Context<'_>, row: &Row) -> impl Iterator<Item = (usize, usize)> {
    let mut measured = ctx.source.line_range(row.line).0;
    let mut width = 0;
    dividers(ctx, row).map(move |at| {
        width += ctx.source.text[measured..at].width();
        measured = at;
        (at, width)
    })
}

#[derive(Clone)]
struct Misplaced {
    line: usize,
    at: usize,
    detail: &'static str,
    fix: Option<Edit>,
}

fn space_at(ctx: &Context<'_>, row: &Row, at: usize) -> Option<Edit> {
    let before = &ctx.source.text[ctx.source.line_range(row.line).0..at];
    let lead = before.trim_start_matches(|c: char| c == '>' || c.is_whitespace());
    (!matches!(lead, "-" | "+" | "*")).then(|| Edit {
        start: at,
        end: at,
        text: " ".to_owned(),
    })
}

const fn removed(start: usize, end: usize) -> Edit {
    Edit {
        start,
        end,
        text: String::new(),
    }
}

fn check_aligned(ctx: &Context<'_>, rows: &[Row], detail: &'static str) -> Vec<Misplaced> {
    let mut errors = Vec::new();
    let Some((header, rest)) = rows.split_first() else {
        return errors;
    };
    let header_columns: Vec<usize> = divider_columns(ctx, header)
        .map(|(_, width)| width)
        .collect();
    for row in rest {
        let mut unmatched = header_columns.len();
        for (at, width) in divider_columns(ctx, row) {
            if unmatched == 0 {
                break;
            }
            if header_columns.binary_search(&width).is_ok() {
                unmatched -= 1;
            } else {
                errors.push(Misplaced {
                    line: row.line,
                    at,
                    detail,
                    fix: None,
                });
            }
        }
    }
    errors
}

fn check_pieces(
    ctx: &Context<'_>,
    row: &Row,
    compact: &mut Vec<Misplaced>,
    tight: &mut Vec<Misplaced>,
) {
    let pieces = pieces(ctx, row.start, row.end);
    for (index, piece) in pieces.iter().enumerate() {
        let Piece::Divider(at) = *piece else { continue };
        let push = |target: &mut Vec<Misplaced>, detail: &'static str, fix: Option<Edit>| {
            target.push(Misplaced {
                line: row.line,
                at,
                detail,
                fix,
            });
        };
        if let Some(previous) = index.checked_sub(1).map(|i| pieces[i]) {
            if let Piece::Whitespace(s, e) = previous {
                if e - s != 1 {
                    push(
                        compact,
                        "Table pipe has extra space to the left for style \"compact\"",
                        Some(removed(s, e - 1)),
                    );
                }
                push(
                    tight,
                    "Table pipe has space to the left for style \"tight\"",
                    Some(removed(s, e)),
                );
            } else {
                push(
                    compact,
                    "Table pipe is missing space to the left for style \"compact\"",
                    space_at(ctx, row, at),
                );
            }
        }
        if let Some(&next) = pieces.get(index + 1) {
            if let Piece::Whitespace(s, e) = next {
                if e != row.end {
                    if e - s != 1 {
                        push(
                            compact,
                            "Table pipe has extra space to the right for style \"compact\"",
                            Some(removed(s, e - 1)),
                        );
                    }
                    push(
                        tight,
                        "Table pipe has space to the right for style \"tight\"",
                        Some(removed(s, e)),
                    );
                }
            } else {
                push(
                    compact,
                    "Table pipe is missing space to the right for style \"compact\"",
                    space_at(ctx, row, at + 1),
                );
            }
        }
    }
}

impl Rule for Md060 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, ctx: &Context<'_>, report: &mut Report) {
        let style = ctx.str_option("style", "any");
        let style = if style.is_empty() { "any" } else { style };
        let aligned_allowed = style == "any" || style == "aligned";
        let compact_allowed = style == "any" || style == "compact";
        let tight_allowed = style == "any" || style == "tight";
        let aligned_delimiter = ctx.bool_option("aligned_delimiter", false);
        for table in tables(ctx) {
            let rows = &table.rows;
            let aligned = if aligned_allowed {
                check_aligned(
                    ctx,
                    rows,
                    "Table pipe does not align with header for style \"aligned\"",
                )
            } else {
                Vec::new()
            };
            let mut compact = Vec::new();
            let mut tight = Vec::new();
            if (compact_allowed || tight_allowed) && !(aligned_allowed && aligned.is_empty()) {
                if aligned_delimiter {
                    let errors = check_aligned(
                        ctx,
                        &rows[..rows.len().min(2)],
                        "Table pipe does not align with header for option \"aligned_delimiter\"",
                    );
                    compact.extend(errors.iter().cloned());
                    tight.extend(errors);
                }
                for row in rows {
                    check_pieces(ctx, row, &mut compact, &mut tight);
                }
            }
            let mut chosen = aligned;
            if compact_allowed && (!aligned_allowed || compact.len() < chosen.len()) {
                chosen = compact;
            }
            if tight_allowed
                && (tight.len() < chosen.len() || (!aligned_allowed && !compact_allowed))
            {
                chosen = tight;
            }
            for found in chosen {
                report
                    .add(found.line)
                    .detail(found.detail)
                    .range(column(ctx, found.at), 1)
                    .fix = found.fix;
            }
        }
    }
}
