use std::collections::BTreeMap;
use std::path::Path;

use rayon::prelude::*;
use serde_json::{Map, Value};

use crate::fixing::fixed;
use crate::inline_config::{InlineLinter, Severity};
use crate::rules::builtin;

type Entry = (
    String,
    usize,
    Option<String>,
    Option<String>,
    Option<(usize, usize)>,
);

fn sorted(entries: Vec<Entry>) -> Vec<String> {
    let mut keys: Vec<String> = entries
        .into_iter()
        .map(|e| serde_json::to_string(&e).expect("entry"))
        .collect();
    keys.sort();
    keys
}

fn added_to<'l>(list: &'l str, id: &'l str) -> impl Iterator<Item = String> + 'l {
    list.lines()
        .filter_map(move |line| line.strip_prefix(id)?.strip_prefix(' '))
        .map(str::to_owned)
}

#[test]
fn matches_markdownlint_on_its_fixtures() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/markdownlint");
    let added = std::fs::read_to_string(dir.join("added-findings.txt")).expect("added");
    let expected: BTreeMap<String, Vec<Entry>> = serde_json::from_str(
        &std::fs::read_to_string(dir.join("expected.json")).expect("expected.json"),
    )
    .expect("parse expected");
    let linter = InlineLinter::new(builtin(), Map::new(), true);
    let compare = |(name, want): (&String, &Vec<Entry>)| {
        let text = std::fs::read_to_string(dir.join(name)).expect("fixture");
        let actual: Vec<Entry> = linter
            .lint(name, &text)
            .iter()
            .map(|(d, _)| {
                (
                    d.rule_names[0].to_owned(),
                    d.line,
                    d.detail.clone(),
                    d.context.clone(),
                    d.range,
                )
            })
            .collect();
        let mut want = sorted(want.clone());
        want.extend(added_to(&added, name));
        want.sort();
        let got = sorted(actual);
        (want != got).then(|| {
            let missing: Vec<&String> = want.iter().filter(|k| !got.contains(k)).collect();
            let extra: Vec<&String> = got.iter().filter(|k| !want.contains(k)).collect();
            format!("{name}\n  missing {missing:?}\n  extra {extra:?}")
        })
    };
    let mismatches: Vec<String> = expected.par_iter().filter_map(compare).collect();
    assert!(
        mismatches.is_empty(),
        "{} files differ\n{}",
        mismatches.len(),
        mismatches
            .iter()
            .take(10)
            .cloned()
            .collect::<Vec<_>>()
            .join("\n")
    );
}

type CallEntry = (
    String,
    usize,
    Option<String>,
    Option<String>,
    Option<(usize, usize)>,
    String,
);

#[derive(serde::Deserialize)]
struct LintCall {
    id: String,
    name: String,
    content: String,
    config: Map<String, Value>,
    inline: bool,
    unsupported: Vec<String>,
    expect: Vec<CallEntry>,
}

fn call_outcome(call: &LintCall) -> Vec<String> {
    if !call.unsupported.is_empty() {
        return vec![format!("not run: {}", call.unsupported.join(", "))];
    }
    let mut keys: Vec<String> = InlineLinter::new(builtin(), call.config.clone(), call.inline)
        .lint(&call.name, &call.content)
        .iter()
        .map(|(d, severity)| {
            let severity = match severity {
                Severity::Error => "error",
                Severity::Warning => "warning",
            };
            serde_json::to_string(&(
                d.rule_names[0],
                d.line,
                &d.detail,
                &d.context,
                d.range,
                severity,
            ))
            .expect("entry")
        })
        .collect();
    keys.sort();
    keys
}

#[test]
fn matches_markdownlint_on_every_lint_call_of_its_tests() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/markdownlint");
    let calls: Vec<LintCall> = serde_json::from_str(
        &std::fs::read_to_string(dir.join("lint-calls.json")).expect("lint-calls.json"),
    )
    .expect("parse lint calls");
    let added = std::fs::read_to_string(dir.join("added-findings.txt")).expect("added");
    let known_text =
        std::fs::read_to_string(dir.join("lint-calls-known-failures.txt")).expect("known");
    let known: Vec<&str> = known_text
        .lines()
        .map(|line| line.split(" #").next().unwrap_or("").trim())
        .filter(|id| !id.is_empty())
        .collect();
    let mut unexpected = Vec::new();
    let mut failing = Vec::new();
    for call in &calls {
        let mut want: Vec<String> = call
            .expect
            .iter()
            .map(|entry| serde_json::to_string(entry).expect("entry"))
            .chain(added_to(&added, &call.id))
            .collect();
        want.sort();
        let got = call_outcome(call);
        if want != got {
            failing.push(call.id.as_str());
            if !known.contains(&call.id.as_str()) {
                unexpected.push(format!("{}\n  want {want:?}\n  got {got:?}", call.id));
            }
        }
    }
    let fixed: Vec<&&str> = known.iter().filter(|id| !failing.contains(id)).collect();
    assert!(
        unexpected.is_empty() && fixed.is_empty(),
        "{} unexpected, fixed {fixed:?}\n{}",
        unexpected.len(),
        unexpected
            .iter()
            .take(15)
            .cloned()
            .collect::<Vec<_>>()
            .join("\n")
    );
}

type FixEntry = (String, usize, usize, usize, String);

#[derive(serde::Deserialize)]
struct Fixes {
    files: BTreeMap<String, Vec<FixEntry>>,
    calls: BTreeMap<String, Vec<FixEntry>>,
}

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

struct Fixed<'a> {
    id: &'a str,
    content: &'a str,
    config: Map<String, Value>,
    inline: bool,
    edits: &'a [FixEntry],
}

fn rules_that_fix_differently(document: &Fixed<'_>) -> Vec<String> {
    let text = plain(document.content);
    builtin()
        .into_iter()
        .filter_map(|rule| {
            let id = rule.meta().id();
            let edits: Vec<&FixEntry> = document.edits.iter().filter(|e| e.0 == id).collect();
            let linter = InlineLinter::new(vec![rule], document.config.clone(), document.inline);
            let same =
                fixed(&linter, &text).is_some_and(|got| got == with_every_edit(&text, &edits));
            (!same).then(|| format!("{} {id}", document.id))
        })
        .collect()
}

#[test]
fn fixes_as_markdownlint_does() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/markdownlint");
    let read = |name: &str| std::fs::read_to_string(dir.join(name)).expect("fixture");
    let expected: Fixes = serde_json::from_str(&read("fixes.json")).expect("parse fixes");
    let calls: Vec<LintCall> = serde_json::from_str(&read("lint-calls.json")).expect("parse calls");
    let contents: BTreeMap<&String, String> = expected
        .files
        .keys()
        .map(|name| (name, read(name)))
        .collect();
    let files = expected.files.iter().map(|(name, edits)| Fixed {
        id: name,
        content: &contents[name],
        config: Map::new(),
        inline: true,
        edits,
    });
    let runnable = calls.iter().filter(|call| call.unsupported.is_empty());
    let documents: Vec<Fixed<'_>> = files
        .chain(runnable.map(|call| Fixed {
            id: &call.id,
            content: &call.content,
            config: call.config.clone(),
            inline: call.inline,
            edits: expected.calls.get(&call.id).map_or(&[], Vec::as_slice),
        }))
        .collect();
    let differences: Vec<String> = documents
        .par_iter()
        .flat_map(rules_that_fix_differently)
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
