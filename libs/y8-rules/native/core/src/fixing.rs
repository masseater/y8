use serde_json::{Map, Value, json};
use y8_core::{Diagnostic, Edit, Rule};

use crate::inline_config::{InlineLinter, Severity};
use crate::rules::builtin;

const MOST_PASSES: usize = 10;

fn linter(names: &[&str], config: Value) -> InlineLinter {
    let rules: Vec<&'static dyn Rule> = builtin()
        .into_iter()
        .filter(|rule| names.is_empty() || names.contains(&rule.meta().id()))
        .collect();
    let Value::Object(config) = config else {
        return InlineLinter::new(rules, Map::new(), true);
    };
    InlineLinter::new(rules, config, true)
}

fn applied(text: &str, findings: &[(Diagnostic, Severity)]) -> String {
    let mut edits: Vec<&Edit> = findings
        .iter()
        .filter_map(|(found, _)| found.fix.as_ref())
        .collect();
    edits.sort_by_key(|edit| (edit.start, edit.end));
    let mut fixed = String::new();
    let mut last = None;
    for edit in edits {
        if last.is_none_or(|last| edit.start > last) {
            fixed.push_str(&text[last.unwrap_or(0)..edit.start]);
            fixed.push_str(&edit.text);
            last = Some(edit.end);
        }
    }
    fixed.push_str(&text[last.unwrap_or(0)..]);
    fixed
}

pub fn fixed(linter: &InlineLinter, written: &str) -> Option<String> {
    let mut text = written.to_owned();
    for _ in 0..MOST_PASSES {
        let next = applied(&text, &linter.lint("a.md", &text));
        if next == text {
            return Some(text);
        }
        text = next;
    }
    None
}

#[test]
fn a_fix_moves_an_item_with_all_that_stands_in_it() {
    for (names, written, expected) in [
        (
            &["MD007"][..],
            "- a\n    - b\n\n        more of b\n",
            "- a\n  - b\n\n      more of b\n",
        ),
        (
            &["MD007"],
            "- a\n    - b\n\n      ```sh\n        x\n      ```\n",
            "- a\n  - b\n\n    ```sh\n      x\n    ```\n",
        ),
        (
            &["MD007"],
            "> - a\n>     - b\n>       > c\n>\n>       d\n",
            "> - a\n>   - b\n>     > c\n>\n>     d\n",
        ),
        (
            &["MD007"],
            "- a\n    - b\n        - c\n          lazy\n  d\n",
            "- a\n  - b\n    - c\n      lazy\n  d\n",
        ),
        (
            &["MD030"],
            "1.  a\n\n        code\n",
            "1. a\n\n       code\n",
        ),
        (
            &["MD030"],
            "1.  a\n\n    ```go\n    {\n    \tb\n    }\n    ```\n",
            "1. a\n\n   ```go\n   {\n   \tb\n   }\n   ```\n",
        ),
        (
            &["MD030"],
            "*   a\n\n    *   b\n\n        ```sh\n        x\n        ```\n",
            "* a\n\n  * b\n\n    ```sh\n    x\n    ```\n",
        ),
        (
            &["MD007", "MD030"],
            "*   a\n    *   b\n        *   c\n\n*   d\n",
            "* a\n  * b\n    * c\n\n* d\n",
        ),
        (&["MD029"], "9. a\n10. b\n\n    c\n", "1. a\n2. b\n\n   c\n"),
        (
            &["MD005"],
            "1. a\n  2. b\n\n     c\n",
            "1. a\n2. b\n\n   c\n",
        ),
        (
            &["MD027"],
            ">  - a\n>\n>        code\n",
            "> - a\n>\n>       code\n",
        ),
        (
            &["MD027"],
            ">  ```\n>    a\n> b\n>  ```\n",
            "> ```\n>   a\n> b\n> ```\n",
        ),
    ] {
        assert_eq!(
            fixed(&linter(names, Value::Null), written).as_deref(),
            Some(expected),
            "{names:?} {written:?}"
        );
    }
}

#[test]
fn a_tab_that_indents_becomes_spaces_up_to_its_tab_stop() {
    for (names, written, expected) in [
        (
            &["MD010"][..],
            "- a\n\t- b\n\t\t- c\n",
            "- a\n    - b\n        - c\n",
        ),
        (
            &["MD010", "MD007"],
            "- a\n\t- b\n\t\t- c\n",
            "- a\n  - b\n    - c\n",
        ),
        (
            &["MD010", "MD030"],
            "1.\ta\n\n\tmore\n\n2.\tb\n",
            "1. a\n\n   more\n\n2. b\n",
        ),
        (&["MD010"], ">\t- a\n>\t- b\n", ">   - a\n>   - b\n"),
        (&["MD010"], "a\tb\n\n\t\tc\td\n", "a b\n\n     c d\n"),
        (&["MD010"], "a\t\t\nb \t\n", "a\nb\n"),
        (&["MD010"], "a  \t\nb\t  \nc\n", "a\nb  \nc\n"),
        (&["MD010"], "```\na\t\n```\n", "```\na \n```\n"),
        (
            &["MD010"],
            "```md\n- a\n\t```\n\tb\n```\n",
            "```md\n- a\n    ```\n b\n```\n",
        ),
        (
            &["MD010"],
            "- a\n\n\t```make\n\tall:\n\t\techo\n\t```\n",
            "- a\n\n    ```make\n    all:\n     echo\n    ```\n",
        ),
        (
            &["MD010"],
            "<ul>\n\t<li>\n\t\ta\n</ul>\n",
            "<ul>\n <li>\n  a\n</ul>\n",
        ),
    ] {
        assert_eq!(
            fixed(&linter(names, Value::Null), written).as_deref(),
            Some(expected),
            "{names:?} {written:?}"
        );
    }
}

#[test]
fn a_blank_line_stands_in_the_quotes_of_both_lines_around_it() {
    for (name, written, expected) in [
        ("MD022", "# a\n+ > # b\n", "# a\n\n+ > # b\n"),
        ("MD022", "> # a\n> b\n", "> # a\n>\n> b\n"),
        ("MD022", "- > a\n  > # b\n", "- > a\n  >\n  > # b\n"),
        ("MD031", "a\n- > ```\n  > ```\n", "a\n\n- > ```\n  > ```\n"),
        ("MD032", "> - a\n# b\n", "> - a\n\n# b\n"),
        (
            "MD058",
            "> | a |\n> | - |\n- b\n",
            "> | a |\n> | - |\n\n- b\n",
        ),
    ] {
        assert_eq!(
            fixed(&linter(&[name], Value::Null), written).as_deref(),
            Some(expected),
            "{name} {written:?}"
        );
    }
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
        ("MD027", ">>a```\n>     >#```\n"),
        ("MD027", ">>$a\n>     >b$\n"),
        ("MD027", ">>a <b\n>     >c>\n"),
    ] {
        assert_eq!(
            fixed(&linter(&[name], Value::Null), written).as_deref(),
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
            fixed(&linter(&names, Value::Null), written).as_deref(),
            Some(expected),
            "{names:?} {written:?}"
        );
    }
}

#[test]
fn a_document_nested_deeper_than_the_call_stack_is_corrected() {
    let quotes = ">".repeat(20_000);
    assert_eq!(
        fixed(&linter(&[], Value::Null), &format!("{quotes}a \n\n\nb\n")),
        Some(format!("{quotes}a\n\nb\n"))
    );
}

#[test]
fn a_line_break_of_spaces_stays() {
    for (br_spaces, written, expected) in [
        (2, "a    \nb   \n", "a  \nb\n"),
        (3, "a    \nb  \n", "a   \nb\n"),
        (0, "a  \nb  \n", "a  \nb\n"),
    ] {
        assert_eq!(
            fixed(
                &linter(&["MD009"], json!({ "MD009": { "br_spaces": br_spaces } })),
                written
            )
            .as_deref(),
            Some(expected),
            "{br_spaces}"
        );
    }
}

#[test]
fn a_rule_reads_tabs_after_a_marker() {
    for (name, written) in [("MD007", ">\t- a\n"), ("MD023", "+\t# a\n")] {
        assert_eq!(
            linter(&[name], Value::Null)
                .lint("a.md", written)
                .iter()
                .map(|(finding, _)| finding.detail.clone())
                .collect::<Vec<_>>(),
            Vec::new(),
            "{name} {written:?}"
        );
    }
}

#[test]
fn a_second_run_of_the_fixes_finds_nothing_to_change() {
    for written in [
        ">+ <!--\n \n-->",
        ">1. ><!--\n>\n-->",
        "*   a\n    1.  b\n\n        *   c\n            - d\n\n                e\n",
    ] {
        assert!(
            fixed(&linter(&[], Value::Null), written).is_some(),
            "{written:?}"
        );
    }
}

#[test]
fn the_labels_without_a_definition_are_reported_from_left_to_right() {
    let written = "[a][] ![b][] [c][c] [^d] [e][f] [g][]\n";
    let found = linter(&["MD052"], Value::Null).lint("a.md", written);
    let columns: Vec<usize> = found
        .iter()
        .filter_map(|(finding, _)| finding.range.map(|(column, _)| column))
        .collect();
    assert_eq!(columns, [1, 7, 14, 21, 26, 33]);
}

const MANY: usize = 4_000;

#[test]
fn a_document_with_many_findings_is_corrected() {
    for (name, piece, expected) in [
        ("MD022", "# a\nb\n\n", "# a\n\nb\n\n"),
        (
            "MD031",
            "a\n```\nb\n```\nc\n\n",
            "a\n\n```\nb\n```\n\nc\n\n",
        ),
        ("MD032", "a\n- b\n# c\n\n", "a\n\n- b\n\n# c\n\n"),
        (
            "MD058",
            "a\n\n|b|\n|-|\n# c\n\n",
            "a\n\n|b|\n|-|\n\n# c\n\n",
        ),
        ("MD052", "[a *b*][c]\n\n", "[a *b*][c]\n\n"),
    ] {
        assert_eq!(
            fixed(&linter(&[name], Value::Null), &piece.repeat(MANY)),
            Some(expected.repeat(MANY)),
            "{name}"
        );
    }
}

#[test]
fn a_document_with_many_unused_definitions_is_corrected() {
    let numbered = |write: fn(usize) -> String| (0..MANY).map(write).collect::<Vec<_>>().concat();
    let written = numbered(|at| format!("[a{at}]: b\n[^c{at}]: d\n\n"));
    let expected = numbered(|at| format!("[^c{at}]: d\n\n"));
    assert_eq!(
        fixed(&linter(&["MD053"], Value::Null), &written),
        Some(expected)
    );
}
