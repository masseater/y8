use std::collections::HashMap;
use std::collections::hash_map::Entry;

use super::config::{Directive, Names};
use super::rule::RuleMeta;
use crate::shared::source::{Source, utf16_len};

pub static UNUSED_DIRECTIVE: RuleMeta = RuleMeta {
    names: &["y8-unused-directive"],
    description: "A y8 comment disables a rule that reports nothing in its range",
    tags: &[],
};

pub struct Name {
    pub text: String,
    indices: Vec<usize>,
}

pub struct Owner {
    pub line: usize,
    pub column: usize,
    pub length: usize,
    pub names: Vec<Name>,
}

#[derive(PartialEq, Eq, Hash, Clone)]
enum Target {
    Rule(usize),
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

fn names_of(parameter: &str, names: &Names, rule_count: usize) -> Vec<Name> {
    let mut found: Vec<Name> = parameter
        .split_whitespace()
        .map(|token| Name {
            text: token.to_owned(),
            indices: names.resolve(token).to_vec(),
        })
        .collect();
    if found.is_empty() {
        found.push(Name {
            text: String::new(),
            indices: (0..rule_count).collect(),
        });
    }
    found
}

fn targets_of(name: &Name) -> Vec<Target> {
    let named = if name.text.is_empty() {
        Target::Everything
    } else {
        Target::Named(name.text.to_uppercase())
    };
    name.indices
        .iter()
        .map(|&rule| Target::Rule(rule))
        .chain(std::iter::once(named))
        .collect()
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
    pub fn build(
        source: &Source,
        directives: &[Directive],
        names: &Names,
        rule_count: usize,
    ) -> Self {
        let mut ranges = Self::default();
        let mut open: HashMap<Target, usize> = HashMap::new();
        for directive in directives.iter().filter(|d| d.y8) {
            match directive.action.as_str() {
                "DISABLE" => {
                    let owner = ranges.owners.len();
                    let named = names_of(&directive.parameter, names, rule_count);
                    for (name, entry) in named.iter().enumerate() {
                        for target in targets_of(entry) {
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
                    }
                    ranges.owners.push(owner_of(source, directive, named));
                }
                "ENABLE" => {
                    let closing: Vec<Target> = if directive.parameter.trim().is_empty() {
                        open.keys().cloned().collect()
                    } else {
                        names_of(&directive.parameter, names, rule_count)
                            .iter()
                            .flat_map(targets_of)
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
                    let named = names_of(&directive.parameter, names, rule_count);
                    let (start, end) = source.line_range(line);
                    for (name, entry) in named.iter().enumerate() {
                        for target in targets_of(entry) {
                            ranges.spans.push(Span {
                                target,
                                start,
                                end: end + 1,
                                owner,
                                name,
                            });
                        }
                    }
                    ranges.owners.push(owner_of(source, directive, named));
                }
                _ => {}
            }
        }
        ranges
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.spans.is_empty()
    }

    #[must_use]
    pub fn covering(&self, rule: usize, offset: usize) -> Vec<(usize, usize)> {
        self.covered_by(&Target::Rule(rule), offset)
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
    use serde_json::{Map, Value};

    use super::super::{External, Input, Linter, Transfer};

    const STRICT: &str = r#"{ "MD013": { "line_length": 40 } }"#;
    const LOOSE: &str = r#"{ "MD013": false }"#;

    type Found = Vec<(String, usize, Option<usize>)>;

    fn linter(config: &str, unused: bool) -> Linter {
        let config: Map<String, Value> = serde_json::from_str::<Value>(config)
            .expect("config")
            .as_object()
            .expect("object")
            .clone();
        Linter::new(config, true).reporting_unused_directives(unused)
    }

    fn found_with(
        text: &str,
        config: &str,
        unused: bool,
        externals: &[(&str, usize, Option<usize>)],
    ) -> (Found, Vec<bool>) {
        let linter = linter(config, unused);
        let result = linter.lint_all(
            &[Input {
                path: "a.md".to_owned(),
                text: text.to_owned(),
            }],
            Transfer::Nothing,
        );
        let file = &result[0];
        let mut diagnostics = file.diagnostics.clone();
        let mut suppressed = Vec::new();
        if let Some(used) = &file.directive_use {
            let findings: Vec<External> = externals
                .iter()
                .map(|(rule, line, column)| External {
                    rule: (*rule).to_owned(),
                    line: *line,
                    column: *column,
                })
                .collect();
            let finished = linter.finish(text, used, &findings);
            diagnostics.extend(finished.unused);
            suppressed = finished.suppressed;
        }
        diagnostics.sort_by_key(|d| d.line);
        let found = diagnostics
            .iter()
            .map(|d| {
                (
                    d.rule_names[0].to_owned(),
                    d.line,
                    d.range.map(|(column, _)| column),
                )
            })
            .collect();
        (found, suppressed)
    }

    fn found(text: &str, config: &str, unused: bool) -> Found {
        found_with(text, config, unused, &[]).0
    }

    #[test]
    fn stops_only_the_characters_between_the_comments() {
        let text =
            "# T\n\nx <!-- y8-disable MD037 --> a * b * c <!-- y8-enable MD037 --> d * e * f\n";
        let rules = found(text, LOOSE, false);
        assert!(
            rules
                .iter()
                .all(|(rule, line, _)| rule == "MD037" && *line == 3)
        );
        assert_ne!(rules.len(), 0);
        let after = text.find("d * e").expect("tail") - text.find("x <!--").expect("line") + 1;
        assert!(
            rules
                .iter()
                .all(|(_, _, column)| column.is_some_and(|c| c >= after))
        );
    }

    #[test]
    fn markdownlint_comments_still_stop_the_whole_line() {
        let text = "# T\n\nx <!-- markdownlint-disable-line MD037 --> a * b * c d * e * f\n";
        assert_eq!(found(text, LOOSE, false), Found::new());
    }

    #[test]
    fn a_range_covers_whole_lines_between_comments() {
        let text = "# T\n\n<!-- y8-disable MD013 -->\na line that is much longer than forty chars with many words in it\n<!-- y8-enable MD013 -->\nanother line that is much longer than forty chars with many words\n";
        let rules = found(text, STRICT, false);
        assert_eq!(rules.len(), 1);
        assert_eq!((rules[0].0.as_str(), rules[0].1), ("MD013", 6));
    }

    #[test]
    fn an_unclosed_comment_runs_to_the_end_of_the_file() {
        let text = "# T\n\n<!-- y8-disable MD013 -->\na line that is much longer than forty chars with many words in it\nand one more line that is much longer than forty chars with many words\n";
        assert_eq!(found(text, STRICT, false), Found::new());
    }

    #[test]
    fn reports_a_comment_that_stops_nothing() {
        let text = "# T\n\nshort\n\n<!-- y8-disable MD013 MD037 -->\na line that is much longer than forty chars with many words in it\n<!-- y8-enable MD013 MD037 -->\n";
        let unused: Vec<_> = found(text, STRICT, true)
            .into_iter()
            .filter(|(rule, _, _)| rule == "y8-unused-directive")
            .collect();
        assert_eq!(unused.len(), 1);
        assert_eq!(unused[0].1, 5);
    }

    #[test]
    fn line_comments_with_the_y8_prefix_report_when_unused() {
        let text = "# T\n\n<!-- y8-disable-next-line MD013 -->\nshort\n";
        let rules = found(text, STRICT, true);
        assert_eq!(rules.len(), 1);
        assert_eq!(
            (rules[0].0.as_str(), rules[0].1),
            ("y8-unused-directive", 3)
        );
        assert_eq!(found(text, STRICT, false), Found::new());
    }

    #[test]
    fn the_y8_prefix_works_without_any_markdownlint_comment() {
        let text = "# T\n\n<!-- y8-disable-next-line MD013 -->\na line that is much longer than forty chars with many words in it\n";
        assert_eq!(found(text, STRICT, true), Found::new());
    }

    #[test]
    fn a_name_that_matches_no_rule_is_reported() {
        let text = "# T\n\n<!-- y8-disable-next-line docs/none -->\nshort\n";
        let rules = found(text, STRICT, true);
        assert_eq!(rules.len(), 1);
        assert_eq!(rules[0].0, "y8-unused-directive");
    }

    #[test]
    fn comments_inside_code_are_not_directives() {
        let text = "# T\n\n`<!-- y8-disable MD013 -->`\n\n``<!-- y8-disable MD013 -->``\n\n```md\n<!-- y8-disable MD013 -->\n```\n\na line that is much longer than forty chars with many words in it\n";
        let rules = found(text, STRICT, true);
        assert_eq!(rules.len(), 1);
        assert_eq!((rules[0].0.as_str(), rules[0].1), ("MD013", 11));
    }

    #[test]
    fn a_name_that_is_not_built_in_stops_findings_of_other_rules_by_range() {
        let text = "# T\n\nx <!-- y8-disable local/no-todo --> TODO <!-- y8-enable local/no-todo --> TODO\n";
        let inside = text.find("TODO").expect("first") - text.find("x <!--").expect("line") + 1;
        let outside = text.rfind("TODO").expect("last") - text.find("x <!--").expect("line") + 1;
        let (_, suppressed) = found_with(
            text,
            LOOSE,
            true,
            &[
                ("local/no-todo", 3, Some(inside)),
                ("local/no-todo", 3, Some(outside)),
                ("local/other", 3, Some(inside)),
            ],
        );
        assert_eq!(suppressed, vec![true, false, false]);
    }

    #[test]
    fn a_comment_that_stops_nothing_is_unused_for_every_rule_source() {
        let text = "# T\n\n<!-- y8-disable-next-line local/no-todo -->\nshort\n";
        let (rules, _) = found_with(text, LOOSE, true, &[]);
        assert_eq!(rules.len(), 1);
        assert_eq!(rules[0].0, "y8-unused-directive");
        let (rules, suppressed) = found_with(text, LOOSE, true, &[("local/no-todo", 4, None)]);
        assert_eq!(rules, Found::new());
        assert_eq!(suppressed, vec![true]);
    }

    #[test]
    fn a_comment_with_no_name_stops_every_rule_source() {
        let text = "# T\n\n<!-- y8-disable-next-line -->\nshort\n";
        let (_, suppressed) = found_with(text, LOOSE, true, &[("any/rule", 4, None)]);
        assert_eq!(suppressed, vec![true]);
    }
}
