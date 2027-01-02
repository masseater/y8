# @r_masseater/y8

This workspace is the Markdown linter without rules. It takes the Markdown trees from the Markdown language of `@r_masseater/vpa-lintframe/tree` (`src/read-markdown`) and runs the rules that the `y8` key of `vite.config.ts` turns on. The settings come from `defineLinter` of `@r_masseater/vpa-lintframe`.

- Keep rules out of this workspace. The official rules live in `libs/y8-rules`; this one only has the rule API and the tree helpers such as `headingsOf`, `linksOf` and `sectionsOf`.
- What a rule sees of other files goes through `projectView` (`src/read-project`), which notes each place for the `reads` of the frame. Put a new way to look at the repository there, or the findings of a rule stay as they were after what it looked at changes; `src/remember.boundary.test.ts` compares a remembered run with a first one.
- A run with no rule turned on fails with `有効なルールが 0 個`.
- This workspace has no parser of its own. A mistake in the tree of a document is one of the Markdown language in [masseater/vpa](github:masseater/vpa/libs/vpa-lintframe/crate/src/languages/markdown), which the Rust rules of `libs/y8-rules` read too, so mend it there.
