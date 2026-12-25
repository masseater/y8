# Configure the recommended preset

The package's documents should be linted with y8's recommended rules, with three exceptions the maintainer asked for.

- The guides use collapsible `<details>` blocks next to the images they already have.
- The maintainer's address, `MAINTAINER` in the fixture, may appear in the documents, and so may clone URLs such as `git@github.com:scope/demo.git`.
- The README keeps its `## Features` section.

Every other finding of the preset must still fail the run.
Write the `y8` section of `vite.config.ts`.

## Check

The starting repository is `PRESET_REPOSITORY` in [the fixture](../../../src/skill-tasks/lint-markdown.test.fixture.ts).
[The check](../../../src/skill-tasks/lint-markdown.boundary.test.ts) lints it with a candidate config and expects exactly the two findings of `docs/notes.md`, and it shows that a readme rule turned off at the top level, an `allowed_elements` list without `img`, and an `emails` list without `git@github.com` each fail.
