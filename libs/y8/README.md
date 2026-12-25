# @r_masseater/y8

![Logo](https://raw.githubusercontent.com/masseater/y8/main/logo.svg)

A Markdown linter for a [Vite+](https://viteplus.dev) repository, configured in the `y8` key of `vite.config.ts`. It parses Markdown in Rust and runs rules written in TypeScript or Rust, and it has no rules of its own: the official rules, including those of [markdownlint](https://github.com/DavidAnson/markdownlint) and some of [agnix](https://github.com/agent-sh/agnix), come from [`@r_masseater/y8-rules`](https://www.npmjs.com/package/@r_masseater/y8-rules).

## Core Concepts

- **Rule**: a check over the parsed Markdown tree, written in TypeScript or Rust.
- **Plugin**: a named set of rules. The package has none, so they come from `extends` or your own plugins.
- **Finding**: a report on a line of a Markdown file.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-lintframe @r_masseater/y8 @r_masseater/y8-rules
```

```ts
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";
import { y8 } from "@r_masseater/y8";
import { recommended } from "@r_masseater/y8-rules";

export default defineConfig({
  y8: {
    extends: [recommended()],
    ignores: ["CHANGELOG.md"],
    rules: { "markdownlint/MD041": "off" },
  },
  run: { tasks: { y8: y8().task } },
});
```

```sh
vp run y8
```

`vp run y8 --fix` writes the correction of each finding that has only one.

Without a rule turned on, the run fails.

## Write a rule

```ts
import { definePlugin, defineRule, proseNodes } from "@r_masseater/y8";

const noTodo = defineRule({
  meta: { description: "No TODO in the text" },
  create: (context) => ({
    document: () => {
      for (const node of proseNodes(context)) {
        if (context.textOf(node).includes("TODO")) {
          context.report({ node, message: "Remove the TODO" });
        }
      }
    },
  }),
});

export const local = definePlugin({ rules: { "no-todo": noTodo } });
```

`proseNodes` gives the text outside code. A rule that knows the only correction adds `fix: { start, end, text }` to the report.

Register it under `plugins: { local }` and turn it on with `rules: { "local/no-todo": "error" }`.

## Skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/y8": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

- [lint-markdown](skills/lint-markdown/SKILL.md)
- [write-markdown-rules](skills/write-markdown-rules/SKILL.md)
