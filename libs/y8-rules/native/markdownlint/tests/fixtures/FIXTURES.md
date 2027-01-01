# markdownlint fixtures

These come from markdownlint 0.42.2. `LICENSE` is its license (MIT). To record them from another version, run `vp run record-markdownlint <version>` in `libs/y8-rules` and change the version in this file.

- `lint-calls.json` holds each document that markdownlint's own tests lint with the built-in rules only, the options of every rule that is on for it, and what markdownlint finds with them when comments in the document change nothing: `[rule, line, column, length, message]`.
- `fixes.json` holds what `applyFixes` of markdownlint does with each finding that has a fix, one at a time, under the id of the document: `[rule, line, start, deleted length, inserted text]`, counted in UTF-16 units of the document without its byte order mark and with `\n` as its line break. The test applies all fixes of one rule and compares the document with what y8 makes of it.
- `added-findings.txt` lists the findings that y8 gives and markdownlint does not, with the reason.
- `fixes-known-differences.txt` lists each `<document> <rule>` whose fixed text differs, under the reason.
- `refused-calls.txt` lists each `<document> <rule>` that y8 refuses because its options have a name or a value that the rule does not take, under the reason.

These lists are written by hand, and an id can name another document after a new recording. `conformance.rs` checks all of them.
