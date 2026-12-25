# Choose the rules for a documentation repository

The repository's Markdown files should follow `recommended()`, and its agent files such as `skills/demo/SKILL.md` should be checked with `agnix()` too.
`AGENTS.md` imports `docs/private.md`, which stays out of the repository, so the maintainer wants the agnix rule `REF-001` off.
Long lines are wanted only in the `docs/` directory, where they must stay within 80 columns; everywhere else long lines stay allowed.
Write the `y8` section of `vite.config.ts`.

## Check

The starting repository is `RULES_REPOSITORY` in [the fixture](../../../src/skill-tasks/choose-markdown-rules.test.fixture.ts).
[The check](../../../src/skill-tasks/choose-markdown-rules.boundary.test.ts) lints it with a candidate config and expects the long line of `docs/guide.md`, the placeholder of `notes.md` and the remaining agnix error of `SKILL.md`, and it shows that a line length set at the top level, a config without `agnix()` and a config that leaves `REF-001` on each fail.
