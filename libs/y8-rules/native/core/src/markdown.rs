use serde_json::{Map, Value};
use vpa_lintframe::{Finding, Input};
use y8_core::{Diagnostic, Input as Source, Linter, Transfer};

use crate::rules::builtin;
use crate::{Described, Read};

pub fn described() -> Vec<Described> {
    builtin()
        .iter()
        .map(|rule| {
            let meta = rule.meta();
            Described {
                name: meta.id().to_owned(),
                description: meta.description.to_owned(),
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

fn finding_of(path: &str, diagnostic: &Diagnostic) -> Finding {
    Finding {
        file: path.to_owned(),
        line: u32::try_from(diagnostic.line).ok(),
        column: diagnostic
            .range
            .and_then(|(column, _)| u32::try_from(column).ok()),
        length: diagnostic
            .range
            .and_then(|(_, length)| u32::try_from(length).ok()),
        message: message_of(diagnostic),
    }
}

pub fn check(name: &str, input: &Input<Read>, options: &Value) -> Option<Vec<Finding>> {
    let rule = builtin()
        .into_iter()
        .find(|rule| rule.meta().id() == name)?;
    let mut config = Map::new();
    config.insert(
        name.to_owned(),
        if options.is_object() {
            options.clone()
        } else {
            Value::Bool(true)
        },
    );
    let linter = Linter::new(vec![rule], config, input.read.inline_config);
    let sources: Vec<Source> = input
        .files
        .iter()
        .map(|file| Source {
            path: file.path.clone(),
            text: file.text.clone(),
        })
        .collect();
    let results = linter.lint_all(&sources, Transfer::Nothing);
    Some(
        results
            .iter()
            .flat_map(|result| {
                result
                    .diagnostics
                    .iter()
                    .map(|diagnostic| finding_of(&result.path, diagnostic))
            })
            .collect(),
    )
}
