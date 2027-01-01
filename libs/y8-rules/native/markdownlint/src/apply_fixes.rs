use serde::Deserialize;
use serde_json::{Value, json};
use vpa_lintframe::{Call, File, Finding};

use crate::Markdownlint;

const MOST_PASSES: usize = 10;

#[derive(Deserialize)]
struct Replacement {
    start: usize,
    end: usize,
    text: String,
}

pub fn calls(rules: &[(&str, Value)]) -> Vec<Call> {
    rules
        .iter()
        .map(|(name, options)| Call {
            name: (*name).to_owned(),
            options: options.clone(),
        })
        .collect()
}

pub fn defaults(names: &[&str]) -> Vec<Call> {
    let rules: Vec<(&str, Value)> = names.iter().map(|name| (*name, json!({}))).collect();
    calls(&rules)
}

pub fn file(text: &str) -> File {
    serde_json::from_value(json!({ "path": "a.md", "text": text })).expect("the file decodes")
}

pub fn found(calls: &[Call], text: &str) -> Vec<Vec<Finding>> {
    let mut findings: Vec<Vec<Finding>> = calls.iter().map(|_| Vec::new()).collect();
    let markdownlint = Markdownlint::new(calls).expect("the rules take their options");
    for (call, finding) in markdownlint.check(&file(text)) {
        findings[call].push(finding);
    }
    findings
}

fn applied(text: &str, findings: &[Vec<Finding>]) -> String {
    let units: Vec<u16> = text.encode_utf16().collect();
    let mut edits: Vec<Replacement> = findings
        .iter()
        .flatten()
        .filter_map(|finding| finding.fix.as_ref())
        .map(|fix| serde_json::from_value(json!(fix)).expect("the fix decodes"))
        .collect();
    edits.sort_by_key(|edit| (edit.start, edit.end));
    let mut fixed: Vec<u16> = Vec::new();
    let mut last = None;
    for edit in edits {
        if last.is_none_or(|last| edit.start > last) {
            fixed.extend(&units[last.unwrap_or(0)..edit.start]);
            fixed.extend(edit.text.encode_utf16());
            last = Some(edit.end);
        }
    }
    fixed.extend(&units[last.unwrap_or(0)..]);
    String::from_utf16(&fixed).expect("a fix cuts between characters")
}

pub fn fixed(calls: &[Call], written: &str) -> Option<String> {
    let mut text = written.to_owned();
    for _ in 0..MOST_PASSES {
        let next = applied(&text, &found(calls, &text));
        if next == text {
            return Some(text);
        }
        text = next;
    }
    None
}
