use std::borrow::Cow;

use serde_json::Value;
use tracing::{debug_span, info_span};
use vpa_lintframe::{Call, File, Meta};
use y8_core::Document;

use crate::facts::Facts;
use crate::finding::AsWritten;
use crate::meaning::keep_the_meaning;
use crate::rule::{Finding, Options, Report, Rule};
use crate::rules::builtin;

#[must_use]
pub fn described() -> Vec<Meta> {
    builtin()
        .iter()
        .map(|rule| {
            let meta = rule.meta();
            Meta {
                name: Cow::Borrowed(meta.id),
                description: Cow::Borrowed(meta.description),
                reads_other_files: false,
            }
        })
        .collect()
}

struct Asked {
    call: usize,
    rule: &'static dyn Rule,
    options: Value,
}

impl Asked {
    fn check(&self, facts: &Facts<'_>) -> Vec<Finding> {
        let mut report = Report::default();
        let _rule = debug_span!("y8.rule", "y8.rule.id" = self.rule.meta().id).entered();
        let options = Options(&self.options);
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            self.rule.check(facts, &options, &mut report);
        }));
        if outcome.is_err() {
            report.findings.clear();
            report
                .add(facts.source.body_line)
                .detail("This rule threw an exception");
        }
        report.findings
    }
}

pub struct Markdownlint {
    asked: Vec<Asked>,
}

impl Markdownlint {
    #[must_use]
    pub fn new(calls: &[Call]) -> Self {
        let known = builtin();
        let asked = calls
            .iter()
            .enumerate()
            .filter_map(|(place, call)| {
                let rule = known.iter().find(|rule| rule.meta().id == call.name)?;
                Some(Asked {
                    call: place,
                    rule: *rule,
                    options: call.options.clone(),
                })
            })
            .collect();
        Self { asked }
    }

    #[must_use]
    pub fn check(&self, file: &File) -> Vec<(usize, vpa_lintframe::Finding)> {
        if self.asked.is_empty() {
            return Vec::new();
        }
        let _file = info_span!("y8.file", "code.file.path" = file.path.as_str()).entered();
        let document = Document::read(&file.text);
        let facts = Facts::new(&document);
        let mut found: Vec<(&Asked, Finding)> = Vec::new();
        for asked in &self.asked {
            let findings = asked.check(&facts);
            found.extend(findings.into_iter().map(|finding| (asked, finding)));
        }
        found.sort_by_key(|(_, finding)| finding.line);
        info_span!("y8.check_fixes").in_scope(|| {
            keep_the_meaning(&document, found.iter_mut().map(|(_, finding)| finding));
        });
        let written = AsWritten::new(file);
        found
            .into_iter()
            .map(|(asked, finding)| {
                let description = asked.rule.meta().description;
                (asked.call, written.finding(description, &finding))
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use vpa_lintframe::Call;

    use super::{Asked, Markdownlint, described};
    use crate::apply_fixes::{calls, defaults, file, fixed, found};
    use crate::facts::Facts;
    use crate::rule::{Options, Report, Rule, RuleMeta, rule};

    rule!(Panics, "panics", "Panics after a finding");

    impl Rule for Panics {
        fn meta(&self) -> &'static RuleMeta {
            &Self::META
        }
        fn check(&self, _: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
            report.add(1);
            report.add(2);
            panic!("a rule that panics");
        }
    }

    rule!(LastLine, "last-line", "Reports the last line");

    impl Rule for LastLine {
        fn meta(&self) -> &'static RuleMeta {
            &Self::META
        }
        fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
            report.add(facts.source.line_count() - 1);
        }
    }

    fn every_rule() -> Vec<Call> {
        let rules = described();
        let names: Vec<&str> = rules.iter().map(|rule| rule.name.as_ref()).collect();
        defaults(&names)
    }

    #[test]
    fn a_document_nested_deeper_than_the_call_stack_is_corrected() {
        let quotes = ">".repeat(20_000);
        assert_eq!(
            fixed(&every_rule(), &format!("{quotes}a \n\n\nb\n")),
            Some(format!("{quotes}a\n\nb\n"))
        );
    }

    #[test]
    fn a_rule_that_panics_is_reported_and_the_other_rules_still_run() {
        let rules: [&'static dyn Rule; 3] = [&LastLine, &Panics, &LastLine];
        let asked = rules
            .into_iter()
            .enumerate()
            .map(|(call, rule)| Asked {
                call,
                rule,
                options: json!({}),
            })
            .collect();
        let found: Vec<_> = Markdownlint { asked }
            .check(&file("---\na: 1\n---\n# A\n\nb"))
            .into_iter()
            .map(|(call, finding)| (call, finding.line, finding.message))
            .collect();
        assert_eq!(
            found,
            [
                (
                    1,
                    Some(4),
                    "Panics after a finding [This rule threw an exception]".to_owned()
                ),
                (0, Some(6), "Reports the last line".to_owned()),
                (2, Some(6), "Reports the last line".to_owned()),
            ]
        );
    }

    #[test]
    fn undefined_references_are_reported_from_left_to_right() {
        let found = found(
            &calls(&[("MD052", json!({}))]),
            "[a][] ![b][] [c][c] [^d] [e][f] [g][] [a][]\n",
        );
        let columns: Vec<_> = found[0].iter().filter_map(|one| one.column).collect();
        assert_eq!(columns, [1, 7, 14, 21, 26, 33, 39]);
    }

    #[test]
    fn a_second_run_of_the_fixes_finds_nothing_to_change() {
        for written in [
            ">+ <!--\n \n-->",
            ">1. ><!--\n>\n-->",
            "*   a\n    1.  b\n\n        *   c\n            - d\n\n                e\n",
            ">  1. | a |\n>    | - |\n>    | b |\n> 2. c\n",
        ] {
            assert!(fixed(&every_rule(), written).is_some(), "{written:?}");
        }
    }

    #[test]
    fn finds_what_generated_documents_showed() {
        let cases = [
            ("MD001", json!({}), "---\ntitle: x\n---\n\n### A\n"),
            (
                "MD009",
                json!({ "strict": true, "code_blocks": true }),
                "```\n \n```\n",
            ),
            ("MD020", json!({}), "# A#\u{a0}\n"),
            ("MD022", json!({}), "> a\n> # B\n> c\n"),
            ("MD038", json!({}), "``)`\u{a0}``\n"),
            ("MD038", json!({}), "`` \u{3000}` a``\n"),
            ("MD038", json!({}), "` a  \n`\n"),
            ("MD007", json!({}), "[^\u{8a9e}]: - a\n"),
            ("MD011", json!({}), "(a)[ (b)[\n(c)[d]\n"),
            ("MD034", json!({}), "\\` [ http://a.bc ` http://c.de\n"),
            ("MD051", json!({}), "[#]: \u{3000}\n"),
            (
                "MD052",
                json!({ "shortcut_syntax": true }),
                "[*\u{8a9e}]\\[]\n",
            ),
            (
                "MD054",
                json!({ "full": false }),
                "[x][b]\n\n[a]: a&#98;\n[b]: ab\n[c]: ab\n[d]: ab\n",
            ),
        ];
        let found = cases.map(|(name, options, text)| {
            let found = found(&calls(&[(name, options)]), text);
            json!(
                found[0]
                    .iter()
                    .map(|one| json!([one.line, one.column, one.length, one.fix]))
                    .collect::<Vec<_>>()
            )
        });
        assert_eq!(
            json!(found),
            json!([
                [[5, null, null, null]],
                [[2, 1, 1, { "start": 4, "end": 5, "text": "" }]],
                [[1, 3, 2, { "start": 0, "end": 5, "text": "# A #" }]],
                [
                    [2, null, null, { "start": 3, "end": 3, "text": "\n>" }],
                    [2, null, null, { "start": 9, "end": 9, "text": "\n>" }]
                ],
                [],
                [[1, 3, 1, { "start": 2, "end": 3, "text": "" }]],
                [[1, 4, 2, { "start": 3, "end": 5, "text": "" }]],
                [[1, 1, 8, null]],
                [[2, 1, 6, { "start": 10, "end": 16, "text": "[c](d)" }]],
                [[1, 20, 11, { "start": 19, "end": 30, "text": "<http://c.de>" }]],
                [],
                [[1, 1, 4, null]],
                [[1, 1, 6, { "start": 0, "end": 6, "text": "[x](a&#98;)" }]],
            ])
        );
    }
}
