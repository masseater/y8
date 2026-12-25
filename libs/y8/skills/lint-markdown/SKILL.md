---
name: lint-markdown
description: Use when setting up or changing Markdown linting with @r_masseater/y8 in a project's vite.config.ts, applying the recommended() rules of @r_masseater/y8-rules, turning a rule off or changing its options for some files, silencing one finding with a comment, or running the y8 command locally or in CI. Covers the y8 key, the rule ids of the markdownlint, docs and readme rules, how extends, rules and overrides combine, and what the command lints and when it fails. For writing a new TypeScript rule, use the write-markdown-rules skill of the same package.
---

# lint-markdown

y8 reads its settings from the `y8` key of `vite.config.ts` and lints the Markdown files git lists.
It has no rules of its own: the rules come from `@r_masseater/y8-rules`, or from rules you write, and a rule that no `rules` entry turns on does not run.
A run with no rule turned on fails with `有効なルールが 0 個`.

## Setup

Install `@r_masseater/vpa`, `@r_masseater/vpa-lintframe`, `@r_masseater/y8` and `@r_masseater/y8-rules` with their peers `effect`, `@effect/platform-node-shared` and `vite-plus`, then add the `y8` key and its task.

```ts
import { defineConfig } from "@r_masseater/vpa";
import { y8 } from "@r_masseater/y8";
import { recommended } from "@r_masseater/y8-rules";

export default defineConfig({
  y8: {
    extends: [recommended()],
    ignores: ["vendor/**", "CHANGELOG.md"],
  },
  run: { tasks: { y8: y8().task } },
});
```

Run it from the directory that holds `vite.config.ts`:

```sh
vp run y8
```

Check: the command prints each finding as `× <rule id>: <message>` with its file, line and text below, then the number of findings, and exits 0 when there is none.

## Core Patterns

### Name a rule

Every rule id is `<plugin>/<rule>`, and a plugin is a key of `plugins` in the same config or in a config it extends.

| Prefix          | Rules                                                      |
| --------------- | ---------------------------------------------------------- |
| `markdownlint/` | the rules of markdownlint, by number: `markdownlint/MD013` |
| `docs/`         | the document rules that `recommended()` registers          |
| `readme/`       | the README rules that `recommended()` registers            |
| your own key    | rules of a plugin under `plugins` in the same config       |

A `rules` id whose plugin has no such rule stops the run before any file is read.
When a finding of a `docs/*` or `readme/*` rule needs explaining, or you need its options, read <skill:@r_masseater/y8-rules#choose-markdown-rules>, which lists them.

### Set options

A rule entry is `"off"`, `"error"`, or a tuple `["error", { ...options }]`.
There is no `"warn"`: a finding fails the run or the rule is off.

```ts
import { defineConfig } from "@r_masseater/vpa";
import { recommended } from "@r_masseater/y8-rules";

export default defineConfig({
  y8: {
    extends: [recommended()],
    rules: {
      "markdownlint/MD009": "off",
      "markdownlint/MD033": ["error", { allowed_elements: ["img", "details", "summary"] }],
      "markdownlint/MD013": ["error", { line_length: 120, code_blocks: false }],
    },
  },
});
```

The rules of markdownlint take markdownlint's option names and values.
`"error"` alone keeps the options an extended config gave the rule.
A tuple with options replaces those options as a whole; they are not merged.
`recommended()` gives `MD033` the option `allowed_elements: ["img"]`, so to allow one more element list `img` again.

### Change rules for some files

`overrides` apply rules to the files their globs match; a glob starting with `!` excludes.

```ts
import { defineConfig } from "@r_masseater/vpa";
import { recommended } from "@r_masseater/y8-rules";

export default defineConfig({
  y8: {
    extends: [recommended()],
    overrides: [
      { files: ["docs/**", "!docs/api/**"], rules: { "markdownlint/MD041": "off" } },
      { files: ["**/README.md"], rules: { "readme/length": ["error", { max: 250 }] } },
    ],
  },
});
```

The configs combine in this order, later winning:

1. the configs in `extends`, in their order, each after its own `extends`
2. the config's own `rules`
3. every `overrides` entry that matches the file, from every layer, in order

So an override from `recommended()` beats the `rules` you write at the top level.
`recommended()` turns every `readme/*` rule off at the top level and on again in an override for `**/README.md`, so a `readme/*` rule is changed only by an override for `**/README.md`.

`ignores` are globs of files the command never lints.

### Silence one finding in the document

```markdown
<!-- y8-disable-next-line markdownlint/MD033 -->

<kbd>Ctrl</kbd>

<!-- y8-disable docs/no-placeholder -->

The TODO list format is described below.
<!-- y8-enable docs/no-placeholder -->
```

A `y8-` comment stops the rules whose ids it names, or every rule when it names none.

| Comment                | Where it stops them                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------- |
| `y8-disable`           | from the end of the comment to the next `y8-enable` that names the rule or names none           |
| `y8-disable-line`      | on its own line                                                                                 |
| `y8-disable-next-line` | on the next line that holds text; blank lines and lines with only such comments are passed over |

A finding without a column belongs to its whole line, so a comment on that line stops it.
A comment inside a code block or a code span is code and stops nothing.
The markdownlint spelling `markdownlint-disable MD033` works for the rules of markdownlint by their number, name or tag, and `markdownlint-disable-file` and the other comments of markdownlint work only in that spelling.
Set `reportUnusedDirectives: true` to report each id in a `y8-` comment that stops nothing as `y8/unused-directive`.
Set `inlineConfig: false` to ignore all such comments.

### Run the command

`y8` with no arguments lints the files `git ls-files -co --exclude-standard` lists that end in `.md`: tracked and untracked files that `.gitignore` does not exclude, in every directory.
Arguments narrow the files: `vp run y8 docs/`.
The directory must be inside a git work tree.
The findings of each file are remembered in `node_modules/.cache/y8` until the file, the rules that apply to it or the versions change, and there is no setting to turn that off.

### Check agent files with agnix

`agnix()` from `@r_masseater/y8-rules` registers the agnix rules that check agent files such as `SKILL.md` and `AGENTS.md`, each as `agnix/<id>`.
Only the findings agnix gives as errors are reported.

```ts
import { defineConfig } from "@r_masseater/vpa";
import { agnix, recommended } from "@r_masseater/y8-rules";

export default defineConfig({
  y8: {
    extends: [recommended(), agnix()],
    rules: { "agnix/AS-004": "off" },
  },
});
```

To turn an agnix rule off, run once, take the rule id from the finding, and set it to `"off"`.

## Common Mistakes

### HIGH: turning a readme rule off at the top level

Wrong:

```ts
import { recommended } from "@r_masseater/y8-rules";

export const y8 = {
  extends: [recommended()],
  rules: { "readme/no-feature-list": "off" },
};
```

Right:

```ts
import { recommended } from "@r_masseater/y8-rules";

export const y8 = {
  extends: [recommended()],
  overrides: [{ files: ["**/README.md"], rules: { "readme/no-feature-list": "off" } }],
};
```

The override for `**/README.md` in `recommended()` is applied after the top-level rules, so the top-level `"off"` never reaches `README.md`.

### HIGH: listing only the new HTML element in MD033

`["error", { allowed_elements: ["details"] }]` replaces the `["img"]` of `recommended()`, and every `<img>` in the documents becomes an error.
Write `allowed_elements: ["img", "details"]`.

### HIGH: passing only your own address to `emails`

`recommended({ emails: [maintainer] })`, where `maintainer` holds your address, sets the `allow` option of `docs/no-email`, which replaces its defaults `git@github.com` and `noreply@anthropic.com`.
A clone URL such as `git@github.com:owner/repo.git` is then reported.
Include the defaults you still need, in lower case: `emails: [maintainer, "git@github.com"]`.

### MEDIUM: writing `"warn"` or `cache`

`"warn"` in `rules` fails the run before any file is read, and `cache` is not a setting of the `y8` key.

## Fix findings

`vp run y8 --fix` corrects the files, and the findings that remain have no single right correction.
A finding that it can correct ends with `(y8 --fix で直る)`.

## Completion

1. Run `vp run y8` in the project; it exits 0 and prints no finding.
2. Break one rule you changed on purpose in a scratch Markdown file and run `vp run y8 <that file>`; the finding appears with the rule id you configured.
3. If the run stops with an id that no plugin has, the prefix is missing from `plugins` or misspelled in `rules` or `overrides`.

## 出典

- [README.md](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/README.md)
- [linter.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8/src/linter.ts)
- [lint.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8/src/lint.ts)
- [recommended.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8-rules/src/recommended.ts)
- [readme-preset.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8-rules/src/readme-preset.ts)
- [lint.test.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8/src/lint.test.ts)
