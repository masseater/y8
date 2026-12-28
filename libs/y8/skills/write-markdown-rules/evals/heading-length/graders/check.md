---
type: llm
focus: trace
---

The starting document is `HEADING_DOCUMENT` in [the fixture](github:masseater/y8/libs/y8/src/skill-tasks/write-markdown-rules.test.fixture.ts).
[The check](github:masseater/y8/libs/y8/src/skill-tasks/write-markdown-rules.boundary.test.ts) registers the candidate rule as `local/heading-length` with `max: 10` and expects one finding on line 5, and it shows that a rule slicing `context.text` with the node's offsets fails.
