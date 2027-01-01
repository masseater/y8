use serde_json::{Value, json};
use vpa_lintframe::Call;

use crate::apply_fixes::{calls, fixed, found};
use crate::rules::builtin;

fn defaults(names: &[&str]) -> Vec<Call> {
    let rules: Vec<(&str, Value)> = names.iter().map(|name| (*name, json!({}))).collect();
    calls(&rules)
}

fn every_rule() -> Vec<Call> {
    let names: Vec<&str> = builtin().iter().map(|rule| rule.meta().id()).collect();
    defaults(&names)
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
            fixed(&defaults(names), written).as_deref(),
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
            fixed(&defaults(names), written).as_deref(),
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
            fixed(&defaults(&[name]), written).as_deref(),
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
fn a_line_break_of_spaces_stays() {
    for (br_spaces, written, expected) in [
        (2, "a    \nb   \n", "a  \nb\n"),
        (3, "a    \nb  \n", "a   \nb\n"),
        (0, "a  \nb  \n", "a  \nb\n"),
    ] {
        assert_eq!(
            fixed(
                &calls(&[("MD009", json!({ "br_spaces": br_spaces }))]),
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
            found(&defaults(&[name]), written)[0]
                .iter()
                .map(|finding| finding.message.clone())
                .collect::<Vec<_>>(),
            Vec::<String>::new(),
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
        ">  1. | a |\n>    | - |\n>    | b |\n> 2. c\n",
    ] {
        assert!(fixed(&every_rule(), written).is_some(), "{written:?}");
    }
}
