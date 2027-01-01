# @r_masseater/y8-rules

![Logo](https://raw.githubusercontent.com/masseater/y8/main/logo.svg)

The official rules for the Markdown linter [`@r_masseater/y8`](https://www.npmjs.com/package/@r_masseater/y8), as functions that return a config. They cover the rules of [markdownlint](https://github.com/DavidAnson/markdownlint), some agent-file checks of [agnix](https://github.com/agent-sh/agnix), and document and README rules written for [Vite+](https://viteplus.dev) repositories.

## Core Concepts

- **Config function**: `recommended()`, `markdownlint()`, `markdownStyle()`, `documents()`, `readme()` or `agnix()`, each turning on one group of rules.
- **Rule group**: markdownlint rules for syntax, `docs/*` for every document, `readme/*` for each `README.md` and agnix for agent files.
- **Rule builder**: a function such as `bannedHeading` or `maxLines` that makes a rule of your own.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/y8 @r_masseater/y8-rules
```

```ts
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";
import { y8 } from "@r_masseater/y8";
import { agnix, recommended } from "@r_masseater/y8-rules";

export default defineConfig({
  y8: {
    extends: [recommended({ emails: ["git@github.com"] }), agnix()],
    rules: { "docs/no-placeholder": "off" },
  },
  run: { tasks: { y8: y8().task } },
});
```

```sh
vp run y8
vp run y8 --fix
```

`--fix` corrects what markdownlint corrects, except an unused footnote definition, and the backslashes that `docs/link-forward-slash` reports in a destination written inside the link; in a reference link such as `[text][label]`, or where the destination has an escaped character, they are only reported.
A finding about layout has no correction where the correction would change the structure of the document, such as moving a paragraph out of its list item.

`recommended()` turns on the markdownlint rules, with settings for prose that keeps one sentence per line, the `docs/*` rules for every file and the `readme/*` rules for each `README.md`. `markdownlint()`, `markdownStyle()`, `documents()`, `readme()` and `agnix()` give the parts on their own. `bannedHeading`, `maxLines`, `noShouting`, `noTimeSensitive` and `titleRule` build rules of your own.

## Skills

The package ships an agent skill in `skills/`. Add `permissions: { "@r_masseater/y8-rules": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links it into the skill directories of your agents.

- [choose-markdown-rules](skills/choose-markdown-rules/SKILL.md)
