# What GitHub does with dollar signs

`github-dollar-signs.json` holds 3,423 short documents with dollar signs and what GitHub shows for each of them, as `[document, math, links]`: the text of every formula, and the number of links to `u` or `gone.md`. The test in `src/document/math.rs` reads each document and compares.

The answers come from GitHub on 2026-12-25. The documents were paragraphs of Markdown files in a branch of this repository, and `GET /repos/masseater/y8/contents/<file>?ref=<branch>` with the header `Accept: application/vnd.github.html+json` returned their HTML, where each formula is a `<math-renderer>` element.

GitHub reads the Markdown first and looks for formulas in the text that is left, so a link between two dollar signs stays a link. Documents where y8 differs on purpose are not in the file:

- A formula that starts with `$$` at the start of a line and ends with `$$` at the end of a later line is one block for y8, whatever stands between. GitHub reads the lines between as Markdown, but other renderers show the formula, and a fix must not turn its `+` into the marker of a list.
- Code between two dollar signs, as in `` $`x`$ ``, is code for y8.
- y8 has no node for a bare URL, and it does not look for formulas in HTML.
