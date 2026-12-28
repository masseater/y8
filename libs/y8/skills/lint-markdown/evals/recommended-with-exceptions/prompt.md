The package's documents should be linted with y8's recommended rules, with three exceptions the maintainer asked for.

- The guides use collapsible `<details>` blocks next to the images they already have.
- The maintainer's address, `MAINTAINER` in the fixture, may appear in the documents, and so may clone URLs such as `git@github.com:scope/demo.git`.
- The README keeps its `## Features` section.

Every other finding of the preset must still fail the run.
Write the `y8` section of `vite.config.ts`.
