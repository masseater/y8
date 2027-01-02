# @r_masseater/y8-rules

This workspace holds the official rules for `@r_masseater/y8` and the functions that return configs from them, such as `recommended()`.

- The markdownlint rules and the agnix rules run in this workspace's own Rust addon. `native/markdownlint` and `native/agnix` hold the two families and do not depend on each other, `native/core` joins them, and `native/node` is the addon.
- In `native/markdownlint/tests/fixtures/`, `lint-calls.json` and `fixes.json` are recorded from markdownlint 0.42.2 (MIT, `LICENSE`); do not edit them by hand. `vp run record-markdownlint <version>` records them from a run of markdownlint's own tests; it downloads markdownlint, so run it only when its version changes, and then change the version here. `cargo nextest run -p y8-rules-markdownlint` compares y8 with them.
- The three `.txt` lists there are written by hand and hold where y8 differs on purpose, each entry under its reason: `added-findings.txt`, `fixes-known-differences.txt` and `refused-calls.txt`. An entry names a document by its id, which can be another document after a new recording, so go through them then.
- A markdownlint rule reads the document only through `Facts` (`native/markdownlint/src/facts`), which computes each derived fact once. Put a new scan of the Markdown there, not in the file of a rule.
- A markdownlint rule names its options and their defaults in `rule!`, and the struct that this makes is the rule: it is read once before the run, and `check` uses the values as they were read. Keep markdownlint's names and defaults. A value that needs preparing, such as a pattern or a list compared without case, has a type that prepares it while it is read, so a wrong one is refused before any file is checked.
- The rule ids in `src/markdownlint/markdownlint-ids.ts` must equal the markdownlint ids the addon lists; the test in `src/markdownlint/markdownlint.boundary.test.ts` checks it.
- Of the rules of agnix, this workspace has only those that find a mistake `@r_masseater/agent-md-rules` does not look for. When an update of agnix changes its rules, the test in `native/agnix/src/lib.rs` fails: add a new rule to `native/agnix/src/rule-ids.json`, which both languages read, only if agent-md-rules misses the mistake it finds, then update `native/agnix/tests/fixtures/agnix-ids.json`.
- The agnix rules return no `reads`. agnix also looks at environment variables such as `HOME` and `PI_CODING_AGENT_DIR`, and `reads` holds only paths, so remembered findings could differ from those of a first run.
- The `docs/*` and `readme/*` rules are written in TypeScript with the rule API of `@r_masseater/y8`.
- Give Rust code tracing spans. `callAddon` records them in the trace of the check, and spans below `info` are left out.
- Build the addon with `vp run native`. The tests depend on that task.
