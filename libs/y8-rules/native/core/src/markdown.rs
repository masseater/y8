use std::borrow::Cow;

use serde_json::Value;
use vpa_lintframe::{Call, File, Finding, Fix, Meta};
use y8_core::{Diagnostic, Edit, Linter, Rule};

use crate::Found;
use crate::rules::builtin;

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

fn message_of(diagnostic: &Diagnostic) -> String {
    let detail = diagnostic
        .detail
        .as_ref()
        .map_or_else(String::new, |detail| format!(" [{detail}]"));
    let context = diagnostic
        .context
        .as_ref()
        .map_or_else(String::new, |context| format!(" [Context: \"{context}\"]"));
    format!("{}{detail}{context}", diagnostic.description)
}

pub struct Markdown {
    linter: Option<Linter>,
    calls: Vec<usize>,
    names: Vec<&'static str>,
}

impl Markdown {
    pub fn new(calls: &[Call]) -> Self {
        let known = builtin();
        let (places, rules): (Vec<usize>, Vec<(&'static dyn Rule, Value)>) = calls
            .iter()
            .enumerate()
            .filter_map(|(place, call)| {
                let rule = known.iter().find(|rule| rule.meta().id == call.name)?;
                Some((place, (*rule, call.options.clone())))
            })
            .unzip();
        Self {
            names: known.iter().map(|rule| rule.meta().id).collect(),
            linter: (!rules.is_empty()).then(|| Linter::new(rules)),
            calls: places,
        }
    }

    pub fn knows(&self, name: &str) -> bool {
        self.names.contains(&name)
    }

    pub fn check(&self, file: &File, fix: &dyn Fn(&Edit) -> Fix) -> Vec<Found> {
        let Some(linter) = &self.linter else {
            return Vec::new();
        };
        linter
            .lint(&file.path, &file.text)
            .iter()
            .map(|diagnostic| Found {
                call: self.calls[diagnostic.rule],
                finding: Finding {
                    file: file.path.clone(),
                    line: u32::try_from(diagnostic.line).ok(),
                    column: diagnostic
                        .range
                        .and_then(|(column, _)| u32::try_from(column).ok()),
                    length: diagnostic
                        .range
                        .and_then(|(_, length)| u32::try_from(length).ok()),
                    message: message_of(diagnostic),
                    fix: diagnostic.fix.as_ref().map(fix),
                },
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use vpa_lintframe::Call;

    use super::described;
    use crate::apply_fixes::{defaults, fixed};

    fn every_rule() -> Vec<Call> {
        let rules = described();
        let names: Vec<&str> = rules.iter().map(|rule| rule.name.as_ref()).collect();
        defaults(&names)
    }

    #[test]
    fn a_fix_that_would_change_the_document_is_not_given() {
        for (name, written) in [
            ("MD007", "*   a\n\n    * b\n"),
            ("MD012", "<pre>\na\n\n\nb\n</pre>\n"),
            ("MD022", "-\n  # a\n"),
            ("MD029", "   10. a\n"),
            ("MD030", "+  >~~~\n   >\ta\n"),
            ("MD007", " +    \ta\n"),
            ("MD007", " +\n     \ta\n"),
            ("MD030", "1.  a\n\n     ```sh\n    \tb\n     ```\n"),
            ("MD030", "1)  1. a\n    #\n   b\n"),
            ("MD049", "*a*_b_\n"),
        ] {
            assert_eq!(
                fixed(&defaults(&[name]), written).as_deref(),
                Some(written),
                "{name}"
            );
        }
    }

    #[test]
    fn the_fixes_of_two_rules_keep_the_document_together() {
        for (names, written, expected) in [
            (
                ["MD007", "MD030"],
                " -  a\n  ```\n  b\n  ```\n",
                "-  a\n  ```\n  b\n  ```\n",
            ),
            (
                ["MD005", "MD030"],
                "1.  a\n 2.  b\n   ```\n   c\n   ```\n",
                "1. a\n2.  b\n   ```\n   c\n   ```\n",
            ),
        ] {
            assert_eq!(
                fixed(&defaults(&names), written).as_deref(),
                Some(expected),
                "{names:?} {written:?}"
            );
        }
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
}
