use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::slice;

use rayon::prelude::*;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};
use vpa_lintframe::Call;

use crate::Markdownlint;
use crate::apply_fixes::{calls, fixed, found};

type Expected = (String, Option<u32>, Option<u32>, Option<u32>, String);

#[derive(Deserialize)]
struct LintCall {
    id: String,
    content: String,
    rules: Map<String, Value>,
    expect: Vec<Expected>,
}

impl LintCall {
    fn calls(&self, refused: &[String]) -> Vec<Call> {
        let rules: Vec<(&str, Value)> = self
            .rules
            .iter()
            .filter(|(name, _)| !refused.contains(&self.call_of(name)))
            .map(|(name, options)| (name.as_str(), options.clone()))
            .collect();
        calls(&rules)
    }

    fn call_of(&self, rule: &str) -> String {
        format!("{} {rule}", self.id)
    }
}

fn read(name: &str) -> String {
    let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    std::fs::read_to_string(directory.join(name)).expect("the fixture is there")
}

fn read_json<T: DeserializeOwned>(name: &str) -> T {
    serde_json::from_str(&read(name)).expect("the fixture decodes")
}

fn listed(name: &str) -> Vec<String> {
    let list = read(name);
    let lines = list.lines().filter(|line| !line.starts_with('#'));
    lines.map(str::to_owned).collect()
}

fn line_of(expected: &Expected) -> String {
    serde_json::to_string(expected).expect("a finding is JSON")
}

fn added_to<'l>(list: &'l str, id: &'l str) -> impl Iterator<Item = String> + 'l {
    list.lines()
        .filter_map(move |line| line.strip_prefix(id)?.strip_prefix(' '))
        .map(str::to_owned)
}

#[test]
fn refuses_only_the_listed_calls() {
    let documents: Vec<LintCall> = read_json("lint-calls.json");
    let refused: BTreeSet<String> = documents
        .iter()
        .flat_map(|document| {
            let calls = document.calls(&[]).into_iter();
            calls
                .filter(|call| Markdownlint::new(slice::from_ref(call)).is_err())
                .map(|call| document.call_of(&call.name))
        })
        .collect();
    let listed = listed("refused-calls.txt").into_iter().collect();
    assert_eq!(refused, listed);
}

#[test]
fn finds_what_markdownlint_finds_in_every_document_of_its_tests() {
    let added = read("added-findings.txt");
    let refused = listed("refused-calls.txt");
    let differing: Vec<String> = read_json::<Vec<LintCall>>("lint-calls.json")
        .par_iter()
        .filter_map(|document| {
            let mut want: Vec<String> = document
                .expect
                .iter()
                .filter(|expected| !refused.contains(&document.call_of(&expected.0)))
                .map(line_of)
                .chain(added_to(&added, &document.id))
                .collect();
            want.sort();
            let calls = document.calls(&refused);
            let mut got: Vec<String> = calls
                .iter()
                .zip(found(&calls, &document.content))
                .flat_map(|(call, findings)| {
                    findings.into_iter().map(|finding| {
                        line_of(&(
                            call.name.clone(),
                            finding.line,
                            finding.column,
                            finding.length,
                            finding.message,
                        ))
                    })
                })
                .collect();
            got.sort();
            let missing: Vec<&String> = want.iter().filter(|one| !got.contains(one)).collect();
            let extra: Vec<&String> = got.iter().filter(|one| !want.contains(one)).collect();
            (want != got)
                .then(|| format!("{}\n missing {missing:#?}\n extra {extra:#?}", document.id))
        })
        .collect();
    assert!(
        differing.is_empty(),
        "{} documents differ\n{}",
        differing.len(),
        differing.join("\n")
    );
}

type FixEntry = (String, usize, usize, usize, String);

fn plain(text: &str) -> String {
    text.trim_start_matches('\u{feff}')
        .replace("\r\n", "\n")
        .replace('\r', "\n")
}

fn with_every_edit(text: &str, edits: &[&FixEntry]) -> String {
    let units: Vec<u16> = text.encode_utf16().collect();
    let mut edits: Vec<(usize, usize, usize, &str)> = edits
        .iter()
        .map(|(_, line, start, length, inserted)| {
            let is_deletion = inserted.is_empty();
            let shift = (0..*start)
                .take_while(|by| {
                    is_deletion && units[start - by - 1] == units[start + length - by - 1]
                })
                .count();
            (start - shift, *line, *length, inserted.as_str())
        })
        .collect();
    edits.sort_unstable();
    edits.dedup();
    let mut fixed: Vec<u16> = Vec::new();
    let mut at = 0;
    let mut last = None;
    for (start, _, length, inserted) in edits {
        let is_second_insertion = length == 0 && last == Some(start);
        if !is_second_insertion {
            fixed.extend(&units[at..start.max(at)]);
            fixed.extend(inserted.encode_utf16());
            at = start.max(at) + length;
        }
        last = Some(start);
    }
    fixed.extend(&units[at..]);
    String::from_utf16_lossy(&fixed)
}

fn rules_that_fix_differently(
    document: &LintCall,
    refused: &[String],
    edits: &[FixEntry],
) -> Vec<String> {
    let text = plain(&document.content);
    document
        .calls(refused)
        .into_iter()
        .filter_map(|call| {
            let edits: Vec<&FixEntry> = edits.iter().filter(|edit| edit.0 == call.name).collect();
            let difference = document.call_of(&call.name);
            let same =
                fixed(&[call], &text).is_some_and(|got| got == with_every_edit(&text, &edits));
            (!same).then_some(difference)
        })
        .collect()
}

#[test]
fn fixes_as_markdownlint_does() {
    let expected: BTreeMap<String, Vec<FixEntry>> = read_json("fixes.json");
    let refused = listed("refused-calls.txt");
    let differences: Vec<String> = read_json::<Vec<LintCall>>("lint-calls.json")
        .par_iter()
        .flat_map(|document| {
            let edits = expected.get(&document.id).map_or(&[][..], Vec::as_slice);
            rules_that_fix_differently(document, &refused, edits)
        })
        .collect();
    let known = listed("fixes-known-differences.txt");
    let unexpected: Vec<&String> = differences
        .iter()
        .filter(|line| !known.contains(line))
        .collect();
    let gone: Vec<&String> = known
        .iter()
        .filter(|line| !differences.iter().any(|found| found == *line))
        .collect();
    assert!(
        unexpected.is_empty() && gone.is_empty(),
        "differ: {unexpected:#?}\nno longer differ: {gone:#?}"
    );
}

type Place = (Option<u32>, Option<u32>, Option<u32>, String);

#[derive(Deserialize)]
struct ShortDocument {
    rule: String,
    #[serde(default = "no_options")]
    options: Value,
    text: String,
    found: Vec<Place>,
    fixed: Option<String>,
}

fn no_options() -> Value {
    json!({})
}

#[test]
fn finds_and_fixes_what_is_written_in_short_documents() {
    for document in read_json::<Vec<ShortDocument>>("short-documents.json") {
        let calls = calls(&[(&document.rule, document.options)]);
        let text = &document.text;
        let findings: Vec<_> = found(&calls, text)
            .into_iter()
            .flatten()
            .map(|finding| {
                (
                    finding.line,
                    finding.column,
                    finding.length,
                    finding.message,
                )
            })
            .collect();
        assert_eq!(findings, document.found, "{} {text:?}", document.rule);
        assert_eq!(
            fixed(&calls, text).as_ref(),
            Some(document.fixed.as_ref().unwrap_or(text)),
            "{} {text:?}",
            document.rule
        );
    }
}
