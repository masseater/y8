use std::borrow::Cow;

use serde_json::Value;
use vpa_lintframe::{Call, File, Finding, Fix, Meta};
use y8_core::{Diagnostic, Edit, Linter, Rule};
use y8_rules_blood::BloodRules;

use crate::Found;
use crate::rules::builtin;

pub fn described() -> Vec<Meta> {
    builtin()
        .iter()
        .map(|rule| {
            let meta = rule.meta();
            Meta {
                name: Cow::Borrowed(meta.id()),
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
                let rule = known.iter().find(|rule| rule.meta().id() == call.name)?;
                Some((place, (*rule, call.options.clone())))
            })
            .unzip();
        Self {
            names: known.iter().map(|rule| rule.meta().id()).collect(),
            linter: (!rules.is_empty()).then(|| {
                let blood = BloodRules::new(&rules);
                Linter::new(rules)
                    .with_findings_ahead(Box::new(move |source, tree| blood.findings(source, tree)))
            }),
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
