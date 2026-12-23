use std::collections::BTreeMap;
use std::path::Path;

use y8_core::{Input, Linter, Severity, Transfer};

use crate::rules::builtin;

type Entry = (
    String,
    usize,
    Option<String>,
    Option<String>,
    Option<(usize, usize)>,
);

fn sorted(mut entries: Vec<Entry>) -> Vec<String> {
    let mut keys: Vec<String> = entries
        .drain(..)
        .map(|e| serde_json::to_string(&e).expect("entry"))
        .collect();
    keys.sort();
    keys
}

#[test]
fn matches_markdownlint_on_its_fixtures() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/markdownlint");
    let expected: BTreeMap<String, Vec<Entry>> = serde_json::from_str(
        &std::fs::read_to_string(dir.join("expected.json")).expect("expected.json"),
    )
    .expect("parse expected");
    let inputs: Vec<Input> = expected
        .keys()
        .map(|name| Input {
            path: name.clone(),
            text: std::fs::read_to_string(dir.join(name)).expect("fixture"),
        })
        .collect();
    let results =
        Linter::new(builtin(), serde_json::Map::new(), true).lint_all(&inputs, Transfer::Nothing);
    let mut mismatches = Vec::new();
    for result in results {
        let actual: Vec<Entry> = result
            .diagnostics
            .iter()
            .map(|d| {
                (
                    d.rule_names[0].to_owned(),
                    d.line,
                    d.detail.clone(),
                    d.context.clone(),
                    d.range,
                )
            })
            .collect();
        let want = sorted(expected[&result.path].clone());
        let got = sorted(actual);
        if want != got {
            let missing: Vec<&String> = want.iter().filter(|k| !got.contains(k)).collect();
            let extra: Vec<&String> = got.iter().filter(|k| !want.contains(k)).collect();
            mismatches.push(format!(
                "{}\n  missing {missing:?}\n  extra {extra:?}",
                result.path
            ));
        }
    }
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
    config: serde_json::Map<String, serde_json::Value>,
    inline: bool,
    unsupported: Vec<String>,
    expect: Vec<CallEntry>,
}

fn call_outcome(call: &LintCall) -> Vec<String> {
    if !call.unsupported.is_empty() {
        return vec![format!("not run: {}", call.unsupported.join(", "))];
    }
    let input = Input {
        path: call.name.clone(),
        text: call.content.clone(),
    };
    let results = Linter::new(builtin(), call.config.clone(), call.inline)
        .lint_all(std::slice::from_ref(&input), Transfer::Nothing);
    let mut keys: Vec<String> = results
        .iter()
        .flat_map(|result| result.diagnostics.iter())
        .map(|d| {
            let severity = match d.severity {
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

fn smallest_edit(before: &str, after: &str) -> (usize, usize, String) {
    let before: Vec<u16> = before.encode_utf16().collect();
    let after: Vec<u16> = after.encode_utf16().collect();
    let shorter = before.len().min(after.len());
    let start = (0..shorter)
        .find(|&index| before[index] != after[index])
        .unwrap_or(shorter);
    let tail = (0..shorter - start)
        .find(|&index| before[before.len() - 1 - index] != after[after.len() - 1 - index])
        .unwrap_or(shorter - start);
    (
        start,
        before.len() - tail - start,
        String::from_utf16_lossy(&after[start..after.len() - tail]),
    )
}

fn fixes_of(linter: &Linter, content: &str) -> Vec<FixEntry> {
    let text = plain(content);
    linter
        .lint("document", &text, Transfer::Nothing)
        .diagnostics
        .iter()
        .filter_map(|diagnostic| {
            let edit = diagnostic.fix.as_ref()?;
            let fixed = format!("{}{}{}", &text[..edit.start], edit.text, &text[edit.end..]);
            let (start, length, inserted) = smallest_edit(&text, &fixed);
            Some((
                diagnostic.rule_names[0].to_owned(),
                diagnostic.line,
                start,
                length,
                inserted,
            ))
        })
        .collect()
}

fn fix_differences(id: &str, want: &[FixEntry], got: &[FixEntry]) -> Vec<String> {
    let missing = want
        .iter()
        .filter(|entry| !got.contains(entry))
        .map(|entry| {
            format!(
                "{id} missing {}",
                serde_json::to_string(entry).expect("entry")
            )
        });
    let extra = got
        .iter()
        .filter(|entry| !want.contains(entry))
        .map(|entry| {
            format!(
                "{id} extra {}",
                serde_json::to_string(entry).expect("entry")
            )
        });
    missing.chain(extra).collect()
}

#[test]
fn fixes_as_markdownlint_does() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/markdownlint");
    let read = |name: &str| std::fs::read_to_string(dir.join(name)).expect("fixture");
    let expected: Fixes = serde_json::from_str(&read("fixes.json")).expect("parse fixes");
    let calls: Vec<LintCall> = serde_json::from_str(&read("lint-calls.json")).expect("parse calls");
    let default = Linter::new(builtin(), serde_json::Map::new(), true);
    let mut differences: Vec<String> = expected
        .files
        .iter()
        .flat_map(|(name, want)| fix_differences(name, want, &fixes_of(&default, &read(name))))
        .collect();
    let runnable = calls.iter().filter(|call| call.unsupported.is_empty());
    differences.extend(runnable.flat_map(|call| {
        let linter = Linter::new(builtin(), call.config.clone(), call.inline);
        let want = expected.calls.get(&call.id).map_or(&[][..], Vec::as_slice);
        fix_differences(&call.id, want, &fixes_of(&linter, &call.content))
    }));
    let known_text = read("fixes-known-differences.txt");
    let known: Vec<&str> = known_text
        .lines()
        .filter(|line| !line.starts_with('#'))
        .collect();
    assert_eq!(known, differences);
}
