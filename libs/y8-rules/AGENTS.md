# @r_masseater/y8-rules

This workspace holds the official rules for `@r_masseater/y8` and the functions that return configs from them, such as `recommended()`.

- The markdownlint rules and the agnix rules run in this workspace's own Rust addon (`native/core`, `native/node`). `native/core/tests/fixtures/markdownlint/` holds fixtures and expected results taken from markdownlint; do not edit them by hand. Check that `cargo nextest run -p y8-rules-core` matches them all.
- On Linux, 17 markdownlint rules run from the Blood package in `native/blood/lint/`, which `native/blood` links into the addon. The Rust rules in `native/core` still run on the other systems and for the options that `native/blood/src/plan.rs` leaves out, so change both together; `native/core/src/blood_agreement.rs` checks that both find the same.
- The rule ids in `src/markdownlint-ids.ts` and `src/agnix-ids.json` must equal the ids the addon lists; the test in `src/markdownlint.boundary.test.ts` checks it.
- Of the rules of agnix, this workspace has only those that find a mistake `@r_masseater/mdlct` does not look for. When an update of agnix changes its rules, the test in `native/core/src/agnix/mod.rs` fails: add a new rule to `RULES` there and to `src/agnix-ids.json` only if mdlct misses the mistake it finds, then update `native/core/tests/fixtures/agnix-ids.json`.
- The `docs/*` and `readme/*` rules are written in TypeScript with the rule API of `@r_masseater/y8`.
- Build the addon with `vp run native`. The tests depend on that task.
