# @r_masseater/y8-rules

This workspace holds the official rules for `@r_masseater/y8` and the functions that return configs from them, such as `recommended()`.

- The markdownlint rules and the agnix rules run in this workspace's own Rust addon. `native/markdownlint` and `native/agnix` hold the two families and do not depend on each other, `native/core` joins them, and `native/node` is the addon. `native/markdownlint/tests/fixtures/` holds fixtures and expected results taken from markdownlint; do not edit them by hand. `vp run record-markdownlint <version>` records them from a run of markdownlint's own tests; it downloads markdownlint, so run it only when its version changes. Check that `cargo nextest run -p y8-rules-markdownlint` matches them all.
- A markdownlint rule reads the document only through `Facts` (`native/markdownlint/src/facts`), which computes each derived fact once. Put a new scan of the Markdown there, not in the file of a rule.
- A markdownlint rule names its options and their defaults in `rule!`, and the struct that this makes is the rule: it is read once before the run, and `check` uses the values as they were read. Keep markdownlint's names and defaults. A value that needs preparing, such as a pattern or a list compared without case, has a type that prepares it while it is read, so a wrong one is refused before any file is checked.
- The rule ids in `src/markdownlint/markdownlint-ids.ts` must equal the markdownlint ids the addon lists; the test in `src/markdownlint/markdownlint.boundary.test.ts` checks it.
- Of the rules of agnix, this workspace has only those that find a mistake `@r_masseater/agent-md-rules` does not look for. When an update of agnix changes its rules, the test in `native/agnix/src/lib.rs` fails: add a new rule to `native/agnix/src/rule-ids.json`, which both languages read, only if agent-md-rules misses the mistake it finds, then update `native/agnix/tests/fixtures/agnix-ids.json`.
- The agnix rules return no `reads`. agnix also looks at environment variables such as `HOME` and `PI_CODING_AGENT_DIR`, and `reads` holds only paths, so remembered findings could differ from those of a first run.
- The `docs/*` and `readme/*` rules are written in TypeScript with the rule API of `@r_masseater/y8`.
- Build the addon with `vp run native`. The tests depend on that task.
