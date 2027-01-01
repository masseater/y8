---
name: choose-markdown-rules
description: Use when deciding which Markdown rules a repository's y8 config turns on with @r_masseater/y8-rules, such as starting from recommended(), adding the agnix rules for agent files, turning on only the documents or readme rules, or changing the options and the files of one rule. Covers recommended(), documents(), readme(), markdownlint(), markdownStyle(), agnix(), the rule ids and options of the docs and readme rules, and the factories bannedHeading, maxLines, noShouting, noTimeSensitive and titleRule that build custom rules. For the y8 key and overrides, use the lint-markdown skill of @r_masseater/y8.
---

# choose-markdown-rules

`@r_masseater/y8-rules` holds the official rules for y8 as functions that return a config to put in `extends`.
Each function registers its plugins and turns its rules on, so nothing runs until a function is in `extends` or a rule is in `rules`.

## Setup

Install `@r_masseater/y8-rules` next to `@r_masseater/y8`, then list the functions you want.

```ts
import { defineConfig } from "@r_masseater/vpa";
import { y8 } from "@r_masseater/y8";
import { agnix, recommended } from "@r_masseater/y8-rules";

export default defineConfig({
  y8: { extends: [recommended(), agnix()] },
  run: { tasks: { y8: y8().task } },
});
```

Check: `vp run y8` exits 0, or prints each finding with its rule id, message and place. `vp run y8 --fix` corrects the findings whose message ends with `(y8 --fix で直る)`; they are those that markdownlint corrects, except an unused footnote definition and a layout whose correction would change the structure of the document, and `docs/link-forward-slash`, except for a reference link such as `[text][label]` and a destination with an escaped character.

## Core Patterns

### Pick the functions

- `recommended(options)` extends `markdownlint()`, `markdownStyle()`, `documents(options)` and `readme()`; this is the usual start.
- `markdownlint()` turns on every markdownlint rule as `markdownlint/MD001` and so on, with markdownlint's defaults.
- `markdownStyle()` adjusts them for prose that keeps one sentence per line: it turns off `MD013`, `MD034` and `MD060` and sets options for `MD024`, `MD026` and `MD033`.
- `documents(options)` turns on the `docs/*` rules for every file; `options.emails` replaces the addresses `docs/no-email` allows.
- `readme()` registers the `readme/*` rules, off at the top level and on for `**/README.md`.
- `agnix()` turns on these rules of agnix for agent files such as `SKILL.md` and `AGENTS.md`; the package has no other rule of agnix. agnix looks at the other files to tell what a file is, so its rules run on every file at each check.
  - `agnix/AS-028`: nothing closes a fenced code block of a skill, so the rest of the file is code.
  - `agnix/CC-MEM-022`: an instruction file such as `CLAUDE.md`, a file in `.claude/rules/` or a file that one of them imports has more than 40,000 characters, and Claude Code may load only its start.
  - `agnix/CC-SK-008`: `allowed-tools` or `disallowed-tools` of a skill names a tool that Claude Code does not have.
  - `agnix/CC-SK-035`: a code block or code span of a skill shows the placeholder that injects the output of a command, and Claude Code runs the command when it loads the skill.
  - `agnix/REF-001`: an `@path` import names a file that does not exist.

[The rules of recommended()](references/preset-rules.md) lists every `docs/*` and `readme/*` rule with its options.

### Change one rule

Put the change after the function in the same config: a top-level `rules` entry beats the extended configs, and an `overrides` entry limits a change to some files.

```ts
import { recommended } from "@r_masseater/y8-rules";

export const y8 = {
  extends: [recommended()],
  rules: { "docs/no-placeholder": "off" },
  overrides: [
    { files: ["docs/**"], rules: { "markdownlint/MD013": ["error", { line_length: 80 }] } },
  ],
};
```

A `readme/*` rule is changed only by an `overrides` entry for `**/README.md`, because `readme()` itself turns them on in an override.

### Build a rule of your own

The factories return a rule to register under your own plugin.

```ts
import { definePlugin } from "@r_masseater/y8";
import { bannedHeading, maxLines } from "@r_masseater/y8-rules";

export const local = definePlugin({
  rules: {
    "no-faq": bannedHeading({
      pattern: /^faq$/iu,
      description: "No FAQ heading",
      message: "put the answer in the text",
    }),
    "short-file": maxLines({ fallback: 200, description: "A file stays short" }),
  },
});
```

`noShouting()` and `noTimeSensitive()` return ready-made rules, and `titleRule` builds a rule on the first heading.
To write a rule that none of these fit, use <skill:@r_masseater/y8#write-markdown-rules>.

## Common Mistakes

### HIGH: setting a markdownlint alias

Rule ids use the number: write `markdownlint/MD013`, not `markdownlint/line-length`; an unknown id stops the run before any file is read.

## Completion

1. Run `vp run y8`; the findings you expect appear with the rule ids you configured.
2. Turn a rule off by its id from a finding and run again; that finding is gone and the others remain.

## 出典

- [index.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8-rules/src/index.ts)
- [recommended.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8-rules/src/recommended.ts)
- [markdownlint.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8-rules/src/markdownlint.ts)
- [shapes.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8-rules/src/shapes.ts)
