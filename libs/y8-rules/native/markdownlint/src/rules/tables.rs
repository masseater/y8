use serde::Deserialize;
use unicode_width::UnicodeWidthStr;
use vpa_lintframe::tree::Edit;

use super::layout::{blank_line_above, blank_line_below, is_list_marker};
use crate::facts::{Facts, Piece, Row};
use crate::rule::{Builtin, Report, Rule, rule};

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
enum PipeStyle {
    Consistent,
    LeadingOnly,
    TrailingOnly,
    LeadingAndTrailing,
    NoLeadingOrTrailing,
    PerTable,
}

#[derive(Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum ColumnStyle {
    Any,
    Aligned,
    Compact,
    Tight,
}

rule!(Md055, "MD055", "Table pipe style", {
    style: PipeStyle = PipeStyle::Consistent,
});

rule!(Md056, "MD056", "Table column count");

rule!(Md058, "MD058", "Tables should be surrounded by blank lines");

rule!(Md060, "MD060", "Table column style", {
    style: ColumnStyle = ColumnStyle::Any,
    aligned_delimiter: bool = false,
});

pub const RULES: &[Builtin] = &[
    Builtin::of::<Md055>(),
    Builtin::of::<Md056>(),
    Builtin::of::<Md058>(),
    Builtin::of::<Md060>(),
];

const fn name_of(pipes: (bool, bool)) -> &'static str {
    match pipes {
        (true, true) => "leading_and_trailing",
        (true, false) => "leading_only",
        (false, true) => "trailing_only",
        (false, false) => "no_leading_or_trailing",
    }
}

impl Rule for Md055 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        let mut everywhere = match self.style {
            PipeStyle::Consistent | PipeStyle::PerTable => None,
            PipeStyle::LeadingOnly => Some((true, false)),
            PipeStyle::TrailingOnly => Some((false, true)),
            PipeStyle::LeadingAndTrailing => Some((true, true)),
            PipeStyle::NoLeadingOrTrailing => Some((false, false)),
        };
        for table in facts.tables() {
            if matches!(self.style, PipeStyle::PerTable) {
                everywhere = None;
            }
            for row in &table.rows {
                let pipes = (row.leading, row.trailing);
                let wanted = *everywhere.get_or_insert(pipes);
                let (expected_leading, expected_trailing) = wanted;
                let (expected, actual) = (name_of(wanted), name_of(pipes));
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
                        .range(facts.column_of(row.start), 1);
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
                        .range(facts.column_of(row.end) - 1, 1);
                }
            }
        }
    }
}

impl Rule for Md056 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        for table in facts.tables() {
            let mut expected = 0;
            for row in &table.rows {
                let actual = row.cells;
                if expected == 0 {
                    expected = actual;
                }
                if actual == expected {
                    continue;
                }
                let end = facts.column_of(row.end) - 1;
                let finding = report.add(row.line);
                if actual < expected {
                    finding
                        .detail(format!("Expected: {expected}; Actual: {actual}; Too few cells, row will be missing data"))
                        .range(end, 1);
                } else {
                    let opening = (!row.leading).then_some(row.start);
                    let cell = opening.into_iter().chain(facts.dividers(row)).nth(expected);
                    let start = facts.column_of(cell.unwrap_or(row.end));
                    finding
                        .detail(format!("Expected: {expected}; Actual: {actual}; Too many cells, extra data will be missing"))
                        .range(start, end - start + 1);
                }
            }
        }
    }
}

impl Rule for Md058 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        for table in facts.tables() {
            blank_line_above(facts, report, table.first);
            blank_line_below(facts, report, table.last);
        }
    }
}

fn divider_columns(facts: &Facts<'_>, row: &Row) -> impl Iterator<Item = (usize, usize)> {
    let mut measured = facts.source.line_range(row.line).0;
    let mut width = 0;
    facts.dividers(row).map(move |at| {
        width += facts.source.text[measured..at].width();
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

fn space_at(facts: &Facts<'_>, row: &Row, at: usize) -> Option<Edit> {
    let lead = &facts.source.text[row.start..at];
    (!is_list_marker(lead.trim_start())).then(|| Edit {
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

fn check_aligned(facts: &Facts<'_>, rows: &[Row], detail: &'static str) -> Vec<Misplaced> {
    let mut errors = Vec::new();
    let Some((header, rest)) = rows.split_first() else {
        return errors;
    };
    let header_columns: Vec<usize> = divider_columns(facts, header)
        .map(|(_, width)| width)
        .collect();
    for row in rest {
        let mut unmatched = header_columns.len();
        for (at, width) in divider_columns(facts, row) {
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
    facts: &Facts<'_>,
    row: &Row,
    compact: &mut Vec<Misplaced>,
    tight: &mut Vec<Misplaced>,
) {
    let pieces = facts.pieces(row.start, row.end);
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
                    space_at(facts, row, at),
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
                    space_at(facts, row, at + 1),
                );
            }
        }
    }
}

impl Rule for Md060 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        let allows = |style| self.style == ColumnStyle::Any || self.style == style;
        let aligned_allowed = allows(ColumnStyle::Aligned);
        let compact_allowed = allows(ColumnStyle::Compact);
        let tight_allowed = allows(ColumnStyle::Tight);
        for table in facts.tables() {
            let rows = &table.rows;
            let aligned = if aligned_allowed {
                check_aligned(
                    facts,
                    rows,
                    "Table pipe does not align with header for style \"aligned\"",
                )
            } else {
                Vec::new()
            };
            let mut compact = Vec::new();
            let mut tight = Vec::new();
            if (compact_allowed || tight_allowed) && !(aligned_allowed && aligned.is_empty()) {
                if self.aligned_delimiter {
                    let errors = check_aligned(
                        facts,
                        &rows[..rows.len().min(2)],
                        "Table pipe does not align with header for option \"aligned_delimiter\"",
                    );
                    compact.extend(errors.iter().cloned());
                    tight.extend(errors);
                }
                for row in rows {
                    check_pieces(facts, row, &mut compact, &mut tight);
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
                    .range(facts.column_of(found.at), 1)
                    .fix = found.fix;
            }
        }
    }
}
