---
type: llm
focus: trace
---

The starting repository is `PRESET_REPOSITORY` in [the fixture](github:masseater/y8/libs/y8-rules/src/skill-tasks/lint-markdown.test.fixture.ts).
[The check](github:masseater/y8/libs/y8-rules/src/skill-tasks/lint-markdown.boundary.test.ts) lints it with a candidate config and expects exactly the address in `docs/guide.md` and the two findings of `docs/notes.md`, and it shows that a readme rule turned off at the top level and an `allowed_elements` list without `img` each fail.
