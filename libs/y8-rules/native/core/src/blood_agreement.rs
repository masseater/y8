use std::path::Path;

use rayon::prelude::*;
use serde_json::{Value, json};
use y8_core::{Diagnostic, Linter, Rule, Source, Tree};
use y8_rules_blood::{BloodRules, Outcome};

use crate::rules::builtin;

const DOCUMENTS: [&str; 6] = [
    "---\n\"Title\" : x\n---\n# A\n<a name='foo'> ```js\n```js\n \n<h1>T</h1>\n\n\n",
    "> > # A\n> > b\n> ## C\n\n1. | a | b\n   |--|--\n   | c\n:::\n",
    "[a][]\n\n[a]: #A\n[a]: <#b> \"t\"\n[Foo\nBar]: /x\n[^1] ((a)[b])(a)[^1]\n",
    "# A {#x-1}\n\n[x](#a--x-1) [x](#X-1) [x](\\#a) [x](#L1C2)\n<A NAME=foo>[x](#foo)</A>\n",
    "$$* a *$$ ** b ** \\_ c _ `* d *`\n#A# \n#\u{fe0f}\u{20e3} b\n##B \\##\n",
    "<!-- # A\n\n# B -->\n\n\n\n<h2 x>\n日本語 \u{3000}\n&#x23;[a &amp; b][c]",
];

fn variants() -> Vec<(&'static str, Value)> {
    vec![
        ("MD009", json!({ "strict": true, "code_blocks": true })),
        (
            "MD009",
            json!({ "list_item_empty_lines": true, "br_spaces": 3 }),
        ),
        ("MD012", json!({ "maximum": 0 })),
        (
            "MD022",
            json!({ "lines_above": [2, 1, -1], "lines_below": 2, "include_front_matter": true }),
        ),
        ("MD025", json!({ "level": 2 })),
        ("MD041", json!({ "level": 2, "allow_preamble": true })),
        ("MD051", json!({ "ignore_case": true })),
        (
            "MD052",
            json!({ "shortcut_syntax": true, "ignored_labels": ["b"] }),
        ),
        ("MD053", json!({ "ignored_definitions": ["foo bar"] })),
        ("MD055", json!({ "style": "per_table" })),
        ("MD055", json!({ "style": "leading_only" })),
    ]
}

fn rules() -> Vec<(&'static dyn Rule, Value)> {
    let known = builtin();
    let variants = variants().into_iter().map(|(id, options)| {
        let rule = known
            .iter()
            .find(|rule| rule.meta().id() == id)
            .expect("a rule");
        (*rule, options)
    });
    known
        .iter()
        .map(|rule| (*rule, json!({})))
        .chain(variants)
        .collect()
}

fn written(diagnostics: &[Diagnostic]) -> Vec<String> {
    let mut lines: Vec<String> = diagnostics
        .iter()
        .map(|found| format!("{found:?}"))
        .collect();
    lines.sort();
    lines
}

#[test]
fn the_rules_in_blood_find_what_the_rules_in_rust_find() {
    let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/markdownlint");
    let mut documents: Vec<String> = std::fs::read_dir(directory)
        .expect("the fixtures")
        .map(|entry| entry.expect("a fixture").path())
        .filter(|path| path.extension().is_some_and(|name| name == "md"))
        .map(|path| std::fs::read_to_string(path).expect("a fixture"))
        .collect();
    documents.extend(DOCUMENTS.map(str::to_owned));
    let blood = BloodRules::new(&rules());
    let rust = Linter::new(rules());
    let routed = BloodRules::new(&rules());
    let both = Linter::new(rules())
        .with_findings_ahead(Box::new(move |source, tree| routed.findings(source, tree)));
    documents.par_iter().for_each(|text| {
        let source = Source::new(text);
        let tree = Tree::parse(&source.text, source.body_start);
        match blood.check(&source, &tree) {
            Outcome::Answered(_) => {}
            Outcome::Refused => assert!(text.contains('Σ'), "refused {text}"),
            Outcome::Trapped(message) => panic!("{message}\n{text}"),
        }
        assert_eq!(
            written(&rust.lint("a.md", text)),
            written(&both.lint("a.md", text)),
            "{text}"
        );
    });
}
