# Rules of the recommended preset

`recommended(options)` from `@r_masseater/y8-rules` extends the configs `markdownlint()`, `markdownStyle()`, `documents()` and `readme()`.

## `markdownlint/*` settings

| Rule                 | Setting                                      |
| -------------------- | -------------------------------------------- |
| `markdownlint/MD013` | off                                          |
| `markdownlint/MD033` | `["error", { allowed_elements: ["img"] }]`   |
| `markdownlint/MD034` | off                                          |
| `markdownlint/MD060` | off                                          |
| `markdownlint/MD024` | `["error", { siblings_only: true }]`         |
| `markdownlint/MD026` | `["error", { punctuation: ".,;:。，；：" }]` |

Every other markdownlint rule keeps markdownlint's default and is on.

## `docs/*`, on for every file

| Rule                      | Reports                                                                                    | Options                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `docs/link-target-exists` | a relative link or image whose target is not a file git lists                              |                                                                                  |
| `docs/link-forward-slash` | a link path with `\`                                                                       |                                                                                  |
| `docs/source-reference`   | a `github:` link with a line anchor such as `#L10`, or an `npm:` link with a version range |                                                                                  |
| `docs/no-local-path`      | a line with a path inside a home directory under `/home`, `/Users` or `C:\Users`           |                                                                                  |
| `docs/no-email`           | an email address                                                                           | `allow`: lower-case addresses, default `git@github.com`, `noreply@anthropic.com` |
| `docs/no-placeholder`     | `TODO`, `FIXME`, `TBD`, `WIP`, or `coming soon` in any letter case, in prose outside code  |                                                                                  |

`recommended({ emails })` sets `allow` of `docs/no-email` to `emails`, replacing the defaults.

## `readme/*`, on only for `**/README.md`

"Published" means the `package.json` in the README's own directory has a string `name` and no `"private": true`.

| Rule                            | Reports                                                                                                              | Options                |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `readme/title`                  | no level 1 title first, or, when published, a title other than the package name                                      |                        |
| `readme/summary`                | the first block after the title, past badges, images and quotes, is not a paragraph of at most `sentences` sentences | `sentences`, default 2 |
| `readme/usage`                  | a published README with no code block and no link to docs                                                            |                        |
| `readme/agent-skills`           | a published package with `skills/**/SKILL.md` whose README has no text about skills                                  |                        |
| `readme/api-section`            | a heading such as API, Options, Configuration, Reference                                                             |                        |
| `readme/length`                 | more than `max` lines                                                                                                | `max`, default 150     |
| `readme/no-toc`                 | a table of contents heading                                                                                          |                        |
| `readme/no-feature-list`        | a Features, Why, Motivation or Benefits heading                                                                      |                        |
| `readme/no-requirements`        | a Requirements, Prerequisites or Compatibility heading                                                               |                        |
| `readme/no-migration`           | a Migration, Upgrading or Breaking changes heading                                                                   |                        |
| `readme/no-inline-project-docs` | a Contributing, Changelog or Security section with more than one block or link                                       |                        |
| `readme/no-unshipped-links`     | in a published README, a link to a file outside the `files` of `package.json`                                        |                        |

Change any of them in an `overrides` entry for `**/README.md`, as the skill explains.

`docs/link-target-exists`, `readme/title` and the other rules that read `package.json` or check that a file exists see only the files git lists, so a file must be tracked, or untracked and not ignored, before a link to it passes.
