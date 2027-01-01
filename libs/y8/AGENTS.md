# @r_masseater/y8

This workspace is the Markdown linter without rules. It reads the files git lists, parses them in Rust (`native/core`, called through the napi addon in `native/node`), and runs the rules that the `y8` key of `vite.config.ts` turns on. The settings come from `defineLinter` of `@r_masseater/vpa-lintframe`.

- Keep rules out of this workspace. The official rules live in `libs/y8-rules`; this one only has the rule API and the tree helpers such as `headingsOf`, `linksOf` and `sectionsOf`.
- What a rule sees of other files goes through `projectView` (`src/read-project`), which notes each place for the `reads` of the frame. Put a new way to look at the repository there, or the findings of a rule stay as they were after what it looked at changes; `src/remember.boundary.test.ts` compares a remembered run with a first one.
- A run with no rule turned on fails with `有効なルールが 0 個`.
- Give Rust code tracing spans. `callAddon` records them in the trace of the check, and spans below `info` are left out.
- Build the addon with `vp run native`. The tests depend on that task.
- `native/core/tests/fixtures/github-dollar-signs.json` was recorded from the HTML GitHub gives for each document. Documents where y8 differs on purpose are left out: `$$` blocks over several lines, which a fix must not take for Markdown, code between dollar signs, bare URLs and HTML.
