---
name: lint-markdown
description: Use when setting up or changing Markdown linting with @r_masseater/y8 in a project's vite.config.ts, applying its recommended preset, turning a rule off or changing its options for some files, silencing one finding with a comment, or running the y8 command locally or in CI. Covers the y8 config section, the rule IDs of the markdownlint, docs and readme rules, how extends, rules and overrides combine, and what the command lints and when it fails. For writing a new TypeScript rule, use the write-markdown-rules skill of the same package.
---

# lint-markdown

y8 reads its settings from the `y8` key of `vite.config.ts` and lints the Markdown files git lists.
Its built-in rules are markdownlint's MD001 to MD060 and give the same results.

## Setup

Install `@r_masseater/y8` with its peers `effect`, `@effect/platform-node-shared` and `vite-plus`, then add the `y8` section.
The side-effect import of `@r_masseater/y8/vite` types the `y8` key; without it `defineConfig` rejects the key.

```ts
import { recommended } from "@r_masseater/y8/presets";
import "@r_masseater/y8/vite";
import { defineConfig } from "vite-plus";

export default defineConfig({
  y8: {
    extends: [recommended()],
    ignores: ["vendor/**", "CHANGELOG.md"],
  },
});
```

Run it from the directory that holds `vite.config.ts`:

```sh
vp exec y8
```

Check: the command prints one line per finding as `path:line:column severity rule message`, and exits 0 when no finding has severity `error`.

## Core Patterns

### Name a rule

Every rule ID is `<plugin>/<rule>`.

| Prefix          | Rules                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| `markdownlint/` | built-in rules, by number or alias: `markdownlint/MD013` and `markdownlint/line-length` are the same rule |
| `docs/`         | the document rules that `recommended()` registers                                                         |
| `readme/`       | the README rules that `recommended()` registers                                                           |
| your own key    | rules of a plugin under `plugins` in the same config                                                      |

An ID without a slash, such as `MD009`, means `markdownlint/MD009`.
An ID whose prefix is neither `markdownlint` nor a key of `plugins` stops the run with `rules name plugins that are not configured: <prefix>`.
When a finding of a `docs/*` or `readme/*` rule needs explaining, or you need its options, read [the preset rules](references/preset-rules.md).

### Set severity and options

A rule entry is `"off"`, `"warn"`, `"error"`, or a tuple `["error", { ...options }]`.
Only `error` findings make the command fail; `warn` findings are printed and the exit code stays 0.

```ts
import { recommended } from "@r_masseater/y8/presets";
import "@r_masseater/y8/vite";
import { defineConfig } from "vite-plus";

export default defineConfig({
  y8: {
    extends: [recommended()],
    rules: {
      "markdownlint/MD009": "warn",
      "markdownlint/MD033": ["error", { allowed_elements: ["img", "details", "summary"] }],
      "markdownlint/MD013": ["error", { line_length: 120, code_blocks: false }],
    },
  },
});
```

Built-in rule options use markdownlint's option names and values.
A severity alone (`"warn"`) keeps the options an extended config gave the rule.
A tuple with options replaces those options as a whole; they are not merged.
`recommended()` gives `MD033` the option `allowed_elements: ["img"]`, so to allow one more element list `img` again.

### Change rules for some files

`overrides` apply rules to the files their globs match; a glob starting with `!` excludes.

```ts
import { recommended } from "@r_masseater/y8/presets";
import "@r_masseater/y8/vite";
import { defineConfig } from "vite-plus";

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

So an override from a preset beats the `rules` you write at the top level.
`recommended()` turns every `readme/*` rule off at the top level and on again in an override for `**/README.md`, so a `readme/*` rule is changed only by an override for `**/README.md`.

An override entry replaces the rule's whole entry, options included: `"warn"` in an override drops the options the rule had, so give the tuple with its options there.

`ignores` are globs of files the command never lints.
They do not apply to the `lint` function, which lints exactly the files it is given.

### Silence one finding in the document

```markdown
<!-- y8-disable-next-line MD033 -->

<kbd>Ctrl</kbd>

<!-- y8-disable docs/no-placeholder -->

The TODO list format is described below.
<!-- y8-enable docs/no-placeholder -->
```

The comments are markdownlint's directives under the `y8-` prefix, and the `markdownlint-` spelling works too: `disable`, `enable`, `disable-line`, `disable-next-line`, `disable-file`, `enable-file`, `capture`, `restore`, `configure-file`.
They take built-in rule names and plugin rule IDs such as `docs/no-placeholder`; a comment with no name stops every rule.
Set `reportUnusedDirectives: true` to report a comment that stops nothing as `y8/unused-directive`.
Set `inlineConfig: false` to ignore all such comments.

### Run the command

`y8` with no arguments lints the files `git ls-files -co --exclude-standard -- '*.md'` lists: tracked and untracked files that `.gitignore` does not exclude, in every directory.
Arguments are git pathspecs that replace `*.md`, so give Markdown patterns: `vp exec y8 'docs/*.md'`.
The directory must be inside a git work tree.

Results of the built-in rules are cached in `node_modules/.cache/y8`, keyed by file content, config and y8 build; set `cache: false` in the `y8` section to turn the cache off.

### Check agent files with agnix

`agnix` from `@r_masseater/y8/rules` is a built-in plugin that checks agent files such as `SKILL.md` and `AGENTS.md`.
Its findings use the key you register it under.

```ts
import { agnix } from "@r_masseater/y8/rules";
import "@r_masseater/y8/vite";
import { defineConfig } from "vite-plus";

export default defineConfig({
  y8: {
    plugins: { agnix },
    rules: { "agnix/AS-004": "off" },
  },
});
```

To turn an agnix rule off, run once, take the rule ID from the finding, and set it to `"off"`.

## Common Mistakes

### HIGH: turning a readme rule off at the top level

Wrong:

```ts
import { recommended } from "@r_masseater/y8/presets";

export const y8 = {
  extends: [recommended()],
  rules: { "readme/no-feature-list": "off" },
};
```

Right:

```ts
import { recommended } from "@r_masseater/y8/presets";

export const y8 = {
  extends: [recommended()],
  overrides: [{ files: ["**/README.md"], rules: { "readme/no-feature-list": "off" } }],
};
```

The preset's override for `**/README.md` is applied after the top-level rules, so the top-level `"off"` never reaches `README.md`.

### HIGH: listing only the new HTML element in MD033

`["error", { allowed_elements: ["details"] }]` replaces the preset's `["img"]`, and every `<img>` in the documents becomes an error.
Write `allowed_elements: ["img", "details"]`.

### HIGH: passing only your own address to `emails`

`recommended({ emails: [maintainer] })`, where `maintainer` holds your address, sets the `allow` option of `docs/no-email`, which replaces its defaults `git@github.com` and `noreply@anthropic.com`.
A clone URL such as `git@github.com:owner/repo.git` is then reported.
Include the defaults you still need, in lower case: `emails: [maintainer, "git@github.com"]`.

### MEDIUM: expecting `ignores` to filter `lint()`

`ignores` become exclude pathspecs of the command's `git ls-files`.
A program that calls `lint({ root, files })` must leave those files out of `files` itself.

## Completion

1. Run `vp exec y8` in the project; it exits 0 and prints no `error` line.
2. Break one rule you changed on purpose in a scratch Markdown file and run `vp exec y8 <that file>`; the finding appears with the rule ID and severity you configured.
3. If the run stops with `rules name plugins that are not configured`, the named prefix is missing from `plugins` or misspelled in `rules` or `overrides`.

## 出典

- [README.md](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/README.md)
- [src/config/types.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/config/types.ts)
- [src/rule/resolve.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/rule/resolve.ts)
- [src/rule/override.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/rule/override.ts)
- [src/check-documents/recommended.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/check-documents/recommended.ts)
- [src/check-documents/readme-preset.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/check-documents/readme-preset.ts)
- [src/lint.test.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/lint.test.ts)
- [src/inline-ranges.test.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/inline-ranges.test.ts)
- [lint-host run-cli/cli.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/lint-host/src/run-cli/cli.ts)
- [lint-host rule/setting.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/lint-host/src/rule/setting.ts)
