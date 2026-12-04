---
name: lint-markdown
description: >
  Use when setting up @r_masseater/y8 in vite.config.ts, writing a Markdown lint rule in
  TypeScript with defineRule, running markdownlint custom rules through it, or fixing what it
  reports. Covers rule severity and options, inline disable comments, and the CLI.
---

# lint-markdown

y8 is a Markdown linter written in Rust. Its built-in rules give the same results as
markdownlint's MD001 to MD060. They are named `markdownlint/<MDxxx or alias>`.

## Setup

```sh
vp add -D @r_masseater/y8
```

```ts
import "@r_masseater/y8/vite";
import { defineConfig } from "vite-plus";

export default defineConfig({
  y8: {
    rules: {
      "markdownlint/MD013": "off",
      "markdownlint/MD024": ["error", { siblings_only: true }],
    },
    ignores: ["vendor/**"],
  },
});
```

Every built-in rule is on as an error unless `rules` says otherwise. A rule entry is `"off"`,
`"warn"`, `"error"`, or a tuple of the severity and markdownlint's options for that rule.

Run `y8` in the repository root. It lints the Markdown files git tracks and prints
`path:line:column severity rule message`. It exits with 1 when any error is reported.

## Per-file rules

`overrides` takes `{ files, rules }` entries, as oxlint does. Globs starting with `!` exclude files,
and later entries win.

Rule packages export presets that return a whole config.
Built-in plugins run inside the native engine, as oxlint's built-in plugins do. `agnix` runs the agnix rules for agent files: register it as `plugins: { agnix }` and its rules are named `agnix/<ID>`, or `<name>/<ID>` under another key. Set one to `"off"`, `"warn"` or `"error"`; unset rules keep agnix's own level.

## Rules in TypeScript

```ts
import { definePlugin, defineRule } from "@r_masseater/y8";

const noTodo = defineRule({
  meta: { description: "No TODO left in the docs" },
  create: (context) => ({
    text: (node) => {
      if (context.textOf(node).includes("TODO")) {
        context.report({ node, message: "Resolve the TODO" });
      }
    },
  }),
});

export const local = definePlugin({ rules: { "no-todo": noTodo } });
```

Register it as `plugins: { local }` and turn it on with `"local/no-todo": "error"`. Visitors are
keyed by node type, and `<type>:exit` runs after the children. The context also gives the parsed
`frontmatter`, `exists(path)` and `filesUnder(directory)` for repository files, and the nearest
`manifest` (package.json).

## markdownlint custom rules

Pass existing markdownlint custom rules as `definePlugin({ markdownlintRules: [rule] })`.
Install `markdownlint` next to y8. They run through markdownlint itself under the plugin's
name, such as `legacy/no-here`.

## Inline comments

markdownlint's comments work and stop a rule for whole lines. `y8-` comments work in place of
`markdownlint-`, as in `<!-- y8-disable-next-line MD033 -->`. Turn them off with
`inlineConfig: false`.

`<!-- y8-disable MD033 -->` and `<!-- y8-enable MD033 -->` stop a rule by character range, not by
line: only a finding that starts between the two comments is hidden, so the comments can sit
inside a paragraph and the text around them is still checked. Without `y8-enable` the range runs
to the end of the file. A finding that carries no column counts as starting at the beginning of
its line. `y8-disable-line` and `y8-disable-next-line` stop the whole line.

A `y8-` comment written inside inline code or a fenced block is text, not a directive, so a document can show an example of one. `markdownlint-` comments are read everywhere, as markdownlint reads them.

A `y8-` comment names a rule by its id, such as `MD033` or `local/no-todo`, and works for every
kind of rule: built-in, written in TypeScript, markdownlint custom rules and plugins. A comment with
no name stops every rule. `markdownlint-` comments stay line based and stop only the
markdownlint-compatible built-in rules.

Set `reportUnusedDirectives: true` to get a `y8/unused-directive` finding for each `y8-` comment
that stops nothing, so a comment is removed once the text it protected is fixed. A finding of a
TypeScript rule that a comment stops counts as use.

## Japanese tokens

`morphemesOf(text)` returns kuromoji-shaped morphemes (`surface_form`, `pos`, `pos_detail_1`,
`basic_form`, `reading`, `word_position`, ...) from the IPADIC dictionary built into the addon,
so a rule can look at Japanese words. `@r_masseater/y8/kuromojin` exports `tokenize` and
`getTokenizer` with kuromojin's signatures.

This skill describes [`src/app/index.ts`](../../src/app/index.ts) and [`src/shared/config/types.ts`](../../src/shared/config/types.ts).
