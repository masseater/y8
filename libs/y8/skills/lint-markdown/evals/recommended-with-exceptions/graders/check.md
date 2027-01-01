---
type: llm
focus: trace
---

The starting repository is `PRESET_REPOSITORY` in [the fixture](github:masseater/y8/libs/y8-rules/src/skill-tasks/lint-markdown.test.fixture.ts).
[The check](github:masseater/y8/libs/y8-rules/src/skill-tasks/lint-markdown.boundary.test.ts) lints it with a candidate config and expects exactly the two findings of `docs/notes.md`, and it shows that a readme rule turned off at the top level, an `allowed_elements` list without `img`, and an `emails` list without `git@github.com` each fail.
