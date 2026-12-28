---
type: llm
focus: trace
---

The starting repository is `RULES_REPOSITORY` in [the fixture](github:masseater/y8/libs/y8-rules/src/skill-tasks/choose-markdown-rules.test.fixture.ts).
[The check](github:masseater/y8/libs/y8-rules/src/skill-tasks/choose-markdown-rules.boundary.test.ts) lints it with a candidate config and expects the long line of `docs/guide.md`, the placeholder of `notes.md` and the remaining agnix error of `SKILL.md`, and it shows that a line length set at the top level, a config without `agnix()` and a config that leaves `REF-001` on each fail.
