# Limit heading length

The documentation is written in Japanese and English, and long headings break the site's sidebar.
Add a y8 rule that reports every heading whose text, without the `#` marks, is longer than a `max` option counted in characters, defaulting to 40.

## Check

The starting document is `HEADING_DOCUMENT` in [the fixture](../../../src/skill-tasks/write-markdown-rules.test.fixture.ts).
[The check](../../../src/skill-tasks/write-markdown-rules.boundary.test.ts) registers the candidate rule as `local/heading-length` with `max: 10` and expects one finding on line 5, and it shows that a rule slicing `context.text` with the node's offsets fails.
