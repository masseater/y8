use std::collections::HashMap;
use std::collections::hash_map::Entry;

use super::directives::Directive;
use super::rule::RuleMeta;
use crate::source::{Source, utf16_len};

pub static UNUSED_DIRECTIVE: RuleMeta = RuleMeta {
    names: &["y8-unused-directive"],
    description: "A y8 comment disables a rule that reports nothing in its range",
    tags: &[],
};

pub struct Name {
    pub text: String,
}

pub struct Owner {
    pub line: usize,
    pub column: usize,
    pub length: usize,
    pub names: Vec<Name>,
}

#[derive(PartialEq, Eq, Hash, Clone)]
enum Target {
    Named(String),
    Everything,
}

struct Span {
    target: Target,
    start: usize,
    end: usize,
    owner: usize,
    name: usize,
}

#[derive(Default)]
pub struct Ranges {
    spans: Vec<Span>,
    pub owners: Vec<Owner>,
}

fn names_of(parameter: &str) -> Vec<Name> {
    let mut found: Vec<Name> = parameter
        .split_whitespace()
        .map(|token| Name {
            text: token.to_owned(),
        })
        .collect();
    if found.is_empty() {
        found.push(Name {
            text: String::new(),
        });
    }
    found
}

fn target_of(name: &Name) -> Target {
    if name.text.is_empty() {
        Target::Everything
    } else {
        Target::Named(name.text.to_uppercase())
    }
}

fn owner_of(source: &Source, directive: &Directive, names: Vec<Name>) -> Owner {
    let line_start = source.line_starts[directive.line];
    let text = &source.text;
    Owner {
        line: directive.line,
        column: utf16_len(&text[line_start..directive.start]) + 1,
        length: utf16_len(&text[directive.start..directive.end]),
        names,
    }
}

impl Ranges {
    #[must_use]
    pub fn build(source: &Source, directives: &[Directive]) -> Self {
        let mut ranges = Self::default();
        let mut open: HashMap<Target, usize> = HashMap::new();
        for directive in directives.iter().filter(|d| d.y8) {
            match directive.action.as_str() {
                "DISABLE" => {
                    let owner = ranges.owners.len();
                    let named = names_of(&directive.parameter);
                    for (name, entry) in named.iter().enumerate() {
                        let target = target_of(entry);
                        if let Entry::Vacant(slot) = open.entry(target.clone()) {
                            slot.insert(ranges.spans.len());
                            ranges.spans.push(Span {
                                target,
                                start: directive.end,
                                end: usize::MAX,
                                owner,
                                name,
                            });
                        }
                    }
                    ranges.owners.push(owner_of(source, directive, named));
                }
                "ENABLE" => {
                    let closing: Vec<Target> = if directive.parameter.trim().is_empty() {
                        open.keys().cloned().collect()
                    } else {
                        names_of(&directive.parameter)
                            .iter()
                            .map(target_of)
                            .collect()
                    };
                    for target in closing {
                        if let Some(span) = open.remove(&target) {
                            ranges.spans[span].end = directive.start;
                        }
                    }
                }
                "DISABLE-LINE" | "DISABLE-NEXT-LINE" => {
                    let line = if directive.action == "DISABLE-LINE" {
                        directive.line
                    } else {
                        directive.line + 1
                    };
                    if line >= source.line_count() {
                        continue;
                    }
                    let owner = ranges.owners.len();
                    let named = names_of(&directive.parameter);
                    let (start, end) = source.line_range(line);
                    for (name, entry) in named.iter().enumerate() {
                        ranges.spans.push(Span {
                            target: target_of(entry),
                            start,
                            end: end + 1,
                            owner,
                            name,
                        });
                    }
                    ranges.owners.push(owner_of(source, directive, named));
                }
                _ => {}
            }
        }
        ranges
    }

    #[must_use]
    pub fn covering_named(&self, rule: &str, offset: usize) -> Vec<(usize, usize)> {
        let named = self.covered_by(&Target::Named(rule.to_uppercase()), offset);
        let every = self.covered_by(&Target::Everything, offset);
        named.into_iter().chain(every).collect()
    }

    fn covered_by(&self, target: &Target, offset: usize) -> Vec<(usize, usize)> {
        self.spans
            .iter()
            .filter(|span| &span.target == target && span.start <= offset && offset < span.end)
            .map(|span| (span.owner, span.name))
            .collect()
    }
}

#[must_use]
pub fn offset_of(source: &Source, line: usize, column: Option<usize>) -> usize {
    let start = source.line_starts[line];
    let Some(column) = column else {
        return start;
    };
    let mut remaining = column.saturating_sub(1);
    let mut offset = start;
    for character in source.line(line).chars() {
        let width = character.len_utf16();
        if remaining < width {
            break;
        }
        remaining -= width;
        offset += character.len_utf8();
    }
    offset
}

#[cfg(test)]
mod tests {
    use serde_json::Map;

    use super::super::{External, Linter};

    fn suppressed(
        text: &str,
        report_unused: bool,
        externals: &[(&str, usize, Option<usize>)],
    ) -> (Vec<bool>, Vec<(usize, Option<usize>)>) {
        let linter =
            Linter::new(Vec::new(), Map::new(), true).reporting_unused_directives(report_unused);
        let findings: Vec<External> = externals
            .iter()
            .map(|(rule, line, column)| External {
                rule: (*rule).to_owned(),
                line: *line,
                column: *column,
            })
            .collect();
        let finished = linter.finish(text, &findings);
        let unused = finished
            .unused
            .iter()
            .map(|d| (d.line, d.range.map(|(column, _)| column)))
            .collect();
        (finished.suppressed, unused)
    }

    #[test]
    fn stops_only_the_characters_between_the_comments() {
        let text = "# T\n\nx <!-- y8-disable local/no-todo --> TODO <!-- y8-enable local/no-todo --> TODO\n";
        let inside = text.find("TODO").expect("first") - text.find("x <!--").expect("line") + 1;
        let outside = text.rfind("TODO").expect("last") - text.find("x <!--").expect("line") + 1;
        let (found, _) = suppressed(
            text,
            true,
            &[
                ("local/no-todo", 3, Some(inside)),
                ("local/no-todo", 3, Some(outside)),
                ("local/other", 3, Some(inside)),
            ],
        );
        assert_eq!(found, vec![true, false, false]);
    }

    #[test]
    fn a_range_covers_whole_lines_between_comments() {
        let text = "# T\n\n<!-- y8-disable a/b -->\none\n<!-- y8-enable a/b -->\ntwo\n";
        let (found, _) = suppressed(text, false, &[("a/b", 4, None), ("a/b", 6, None)]);
        assert_eq!(found, vec![true, false]);
    }

    #[test]
    fn an_unclosed_comment_runs_to_the_end_of_the_file() {
        let text = "# T\n\n<!-- y8-disable a/b -->\none\ntwo\n";
        let (found, _) = suppressed(text, false, &[("a/b", 4, None), ("a/b", 5, None)]);
        assert_eq!(found, vec![true, true]);
    }

    #[test]
    fn reports_a_comment_that_stops_nothing() {
        let text =
            "# T\n\nshort\n\n<!-- y8-disable a/b a/c -->\nlong\n<!-- y8-enable a/b a/c -->\n";
        let (_, unused) = suppressed(text, true, &[("a/b", 6, None)]);
        assert_eq!(unused.len(), 1);
        assert_eq!(unused[0].0, 5);
    }

    #[test]
    fn line_comments_report_when_unused() {
        let text = "# T\n\n<!-- y8-disable-next-line a/b -->\nshort\n";
        let (_, unused) = suppressed(text, true, &[]);
        assert_eq!(unused.len(), 1);
        assert_eq!(unused[0].0, 3);
        let (_, quiet) = suppressed(text, false, &[]);
        assert_eq!(quiet, Vec::new());
    }

    #[test]
    fn comments_inside_code_are_not_directives() {
        let text = "# T\n\n`<!-- y8-disable a/b -->`\n\n``<!-- y8-disable a/b -->``\n\n```md\n<!-- y8-disable a/b -->\n```\n\nlong\n";
        let (found, unused) = suppressed(text, true, &[("a/b", 11, None)]);
        assert_eq!(found, vec![false]);
        assert_eq!(unused, Vec::new());
    }

    #[test]
    fn a_comment_with_no_name_stops_every_rule() {
        let text = "# T\n\n<!-- y8-disable-next-line -->\nshort\n";
        let (found, _) = suppressed(text, true, &[("any/rule", 4, None)]);
        assert_eq!(found, vec![true]);
    }

    #[test]
    fn markdownlint_comments_do_not_stop_findings_here() {
        let text = "# T\n\n<!-- markdownlint-disable-next-line a/b -->\nshort\n";
        let (found, _) = suppressed(text, true, &[("a/b", 4, None)]);
        assert_eq!(found, vec![false]);
    }
}
