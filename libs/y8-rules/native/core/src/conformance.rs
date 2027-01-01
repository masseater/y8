use std::collections::BTreeMap;
use std::path::Path;

use rayon::prelude::*;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value};
use vpa_lintframe::Call;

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
    fn calls(&self) -> Vec<Call> {
        let rules: Vec<(&str, Value)> = self
            .rules
            .iter()
            .map(|(name, options)| (name.as_str(), options.clone()))
            .collect();
        calls(&rules)
    }
}

fn read(name: &str) -> String {
    let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/markdownlint");
    std::fs::read_to_string(directory.join(name)).expect("the fixture is there")
}

fn read_json<T: DeserializeOwned>(name: &str) -> T {
    serde_json::from_str(&read(name)).expect("the fixture decodes")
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
fn finds_what_markdownlint_finds_in_every_document_of_its_tests() {
    let added = read("added-findings.txt");
    let differing: Vec<String> = read_json::<Vec<LintCall>>("lint-calls.json")
        .par_iter()
        .filter_map(|document| {
            let mut want: Vec<String> = document
                .expect
                .iter()
                .map(line_of)
                .chain(added_to(&added, &document.id))
                .collect();
            want.sort();
            let calls = document.calls();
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

fn rules_that_fix_differently(document: &LintCall, edits: &[FixEntry]) -> Vec<String> {
    let text = plain(&document.content);
    document
        .calls()
        .into_iter()
        .filter_map(|call| {
            let edits: Vec<&FixEntry> = edits.iter().filter(|edit| edit.0 == call.name).collect();
            let difference = format!("{} {}", document.id, call.name);
            let same =
                fixed(&[call], &text).is_some_and(|got| got == with_every_edit(&text, &edits));
            (!same).then_some(difference)
        })
        .collect()
}

#[test]
fn fixes_as_markdownlint_does() {
    let expected: BTreeMap<String, Vec<FixEntry>> = read_json("fixes.json");
    let differences: Vec<String> = read_json::<Vec<LintCall>>("lint-calls.json")
        .par_iter()
        .flat_map(|document| {
            let edits = expected.get(&document.id).map_or(&[][..], Vec::as_slice);
            rules_that_fix_differently(document, edits)
        })
        .collect();
    let known_text = read("fixes-known-differences.txt");
    let known: Vec<&str> = known_text
        .lines()
        .filter(|line| !line.starts_with('#'))
        .collect();
    let unexpected: Vec<&String> = differences
        .iter()
        .filter(|line| !known.contains(&line.as_str()))
        .collect();
    let gone: Vec<&&str> = known
        .iter()
        .filter(|line| !differences.iter().any(|found| found == *line))
        .collect();
    assert!(
        unexpected.is_empty() && gone.is_empty(),
        "differ: {unexpected:#?}\nno longer differ: {gone:#?}"
    );
}
