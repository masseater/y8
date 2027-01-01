# Rules of the recommended preset

`recommended()` from `@r_masseater/y8-rules` extends the configs `markdownlint()`, `markdownStyle()`, `documents()` and `readme()`.

## `markdownlint/*` settings

`markdownStyle()` turns off `MD013` and sets options for `MD024` and `MD033`.
An entry of your own for one of these rules replaces its options, so repeat the ones to keep, such as `allowed_elements: ["img"]` of `MD033`.

Every other markdownlint rule keeps markdownlint's default and is on.
Two rules treat footnotes differently from markdownlint: `markdownlint/MD052` also reports a reference such as `[^1]` that has no definition, and `--fix` keeps an unused definition that `markdownlint/MD053` reports, since deleting it would lose its text when only the label is misspelled.
A finding about layout has no correction where the correction would change the structure of the document, such as moving a paragraph out of its list item.

## `docs/*`, on for every file

| Rule                      | Reports                                                                                                                      |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `docs/link-target-exists` | a relative link or image whose target is neither a file git lists nor a directory that holds one                             |
| `docs/link-forward-slash` | a link path with `\`; `--fix` corrects it except in a reference link or next to an escaped character                         |
| `docs/source-reference`   | a `github:` or `npm:` link that is in neither of the forms below                                                             |
| `docs/no-local-path`      | a line with a path inside a home directory under `/home`, `/Users` or `C:\Users`                                             |
| `docs/no-email`           | an email address, but not `git@github.com`, `noreply@anthropic.com` or a name that ends with a file extension such as `.png` |
| `docs/no-placeholder`     | `TODO`, `FIXME`, `TBD`, `WIP`, or `coming soon` in any letter case, in prose outside code                                    |

`docs/source-reference` accepts `github:<owner>/<repo>[/<path>][#<symbol>]` and `npm:<package>[@<version>]`.
The path has no empty, `.` or `..` segment and no slash at its end, and the symbol needs a path before it and is a declared name such as `Config.validate`, not a line such as `L10`.
The version is an exact one such as `1.2.3` or a dist-tag such as `latest`, not a range.

## `readme/*`, on only for `**/README.md`

"Published" means the `package.json` in the README's own directory has a string `name` and no `"private": true`.

| Rule                            | Reports                                                                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `readme/title`                  | no level 1 title first, past badges, images and comments, or, when published, a title other than the package name              |
| `readme/summary`                | the first block after the title, past badges, images and quotes, is not a paragraph of at most 2 sentences                     |
| `readme/usage`                  | a published README with no code block and no link whose text or URL has a word such as docs, documentation or guide            |
| `readme/agent-skills`           | a published package that ships a `skills/**/SKILL.md` and whose README has no code that turns its `skills` on in `permissions` |
| `readme/api-section`            | a heading such as API, Options, Configuration, Reference                                                                       |
| `readme/length`                 | more than 150 lines                                                                                                            |
| `readme/no-toc`                 | a table of contents heading                                                                                                    |
| `readme/no-feature-list`        | a Features, Why, Motivation or Benefits heading                                                                                |
| `readme/no-requirements`        | a Requirements, Prerequisites or Compatibility heading                                                                         |
| `readme/no-migration`           | a Migration, Upgrading or Breaking changes heading                                                                             |
| `readme/no-inline-project-docs` | a Contributing, Changelog or Security section with more than one block or link                                                 |
| `readme/no-unshipped-links`     | in a published README, a link to a file that `npm pack` leaves out because of `files` in `package.json`                        |

Change any of them in an `overrides` entry for `**/README.md`, as the skill explains.

`readme/agent-skills` reads each code block and code span as YAML and passes when one has `permissions: { "<package name>": { skills: true } }`, or a list of skill names in place of `true`; its message holds the setting for the package.

`docs/link-target-exists`, `readme/title` and the other rules that read `package.json` or check that a file exists see only the files git lists, so a file must be tracked, or untracked and not ignored, before a link to it passes.
