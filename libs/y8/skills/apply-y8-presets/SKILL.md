---
name: apply-y8-presets
description: >
  Use when choosing which @r_masseater/y8/presets presets a repository extends, setting their
  options, fixing what their docs/ and readme/ rules report, or building a new preset with
  the helpers of @r_masseater/y8/rules.
---

# apply-y8-presets

Each preset returns a y8 config for one concern. A config lists the presets it wants in
`extends`; its own `rules` and `overrides` come after them and win. The rules run on the tree y8
has already parsed, so they add no second parse.

## 前提

- <skill:@r_masseater/y8#lint-markdown>

## Setup

```ts
import "@r_masseater/y8/vite";
import { recommended } from "@r_masseater/y8/presets";
import { defineConfig } from "vite-plus";

export default defineConfig({
  y8: { extends: [recommended({ emails: ["git@github.com"] })] },
});
```

## Presets

`recommended({ emails })` turns on three concerns:

- the built-in `markdownlint/*` rules, with long lines, bare URLs and table column style left to the author;
- `docs/*` in every Markdown file, where `emails` lists the addresses `docs/no-email` allows;
- `readme/*` in `README.md`.

Rules for `AGENTS.md`, `CLAUDE.md` and `SKILL.md` come from `mdlct()` of `@r_masseater/mdlct/y8`, which a config extends next to `recommended`.

## Write a preset

`@r_masseater/y8/rules` holds what the presets are built from, with no native code: `defineRule` and `definePlugin`, the Markdown helpers (`titleOf`, `sectionsOf`, `subHeadingsOf`, `linksOf`, `proseNodes` and the rest), the option readers (`stringsOption`, `numberOption`), rule shapes (`bannedHeading`, `maxLines`, `titleRule`, `noShouting`, `noTimeSensitive`) and the config helpers `turned`, `withOptions` and `whenGiven` that switch a whole plugin on or off.

This skill describes [`src/app/presets.ts`](../../src/app/presets.ts), [`src/app/rules.ts`](../../src/app/rules.ts) and [`src/features/check-documents/model/recommended.ts`](../../src/features/check-documents/model/recommended.ts).
