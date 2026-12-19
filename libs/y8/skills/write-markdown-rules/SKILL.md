---
name: write-markdown-rules
description: Use when a project needs a Markdown check that markdownlint's rules do not cover and wants it as a TypeScript rule run by @r_masseater/y8, such as limiting heading length, requiring a section, or checking links against the files in the repository, and when testing such a rule from code with lint(). Covers defineRule and definePlugin, the visitors and node data of the Markdown tree, reading options, reporting positions, the helpers in @r_masseater/y8/rules, and what the rule can see of the repository. For turning rules on and off in vite.config.ts, use the lint-markdown skill of the same package.
---

# write-markdown-rules

A y8 rule is a TypeScript object with `meta` and `create`.
`create` gets a `RuleContext` for one file and returns visitors keyed by node type.
Rules are grouped in a plugin, and the plugin is registered under a key in the `y8` config.

## 前提

- <skill:@r_masseater/y8#lint-markdown> for the `y8` section, rule IDs, severities and overrides
- [src/config/types.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/config/types.ts)
- [src/run-rules/run.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/run-rules/run.ts)
- [src/run-rules/document.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/run-rules/document.ts)
- [src/rule/resolve.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/rule/resolve.ts)
- [src/read-project/project.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/read-project/project.ts)
- [src/check-documents/markdown.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/check-documents/markdown.ts)
- [src/check-documents/general-rules.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/check-documents/general-rules.ts)
- [src/lint.test.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/lint.test.ts)
- [src/presets.test.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/y8/src/presets.test.ts)

## Setup

Write the rules in their own module and import it from `vite.config.ts`.
Import from `@r_masseater/y8/rules`, which holds the rule API without the native linter.

```ts
// markdown-rules.ts
import { definePlugin, defineRule, headingOf, numberOption } from "@r_masseater/y8/rules";

const maxLength = numberOption({ key: "max", fallback: 40 });
const segmenter = new Intl.Segmenter();

const headingLength = defineRule({
  meta: { description: "Headings stay short" },
  create: (context) => {
    const max = maxLength(context);
    return {
      heading: (node) => {
        const length = Array.from(segmenter.segment(headingOf(context)(node).text)).length;
        if (length > max) {
          context.report({ node, message: `Heading has ${length} characters; keep it to ${max}` });
        }
      },
    };
  },
});

export const local = definePlugin({ rules: { "heading-length": headingLength } });
```

```ts
// vite.config.ts
import "@r_masseater/y8/vite";
import { defineConfig } from "vite-plus";

import { local } from "./markdown-rules.ts";

export default defineConfig({
  y8: {
    plugins: { local },
    rules: { "local/heading-length": ["error", { max: 60 }] },
  },
});
```

The rule's ID is `<plugin key>/<rule key>`, here `local/heading-length`.
Check: `vp exec y8` prints `local/heading-length` findings for headings over 60 characters.

## Core Patterns

### Visit nodes

Visitor keys are node types; `<type>:exit` runs after the node's children.
`document` runs once per file on the root, so a rule that looks at the whole file reports from there.

Node types: `document`, `paragraph`, `heading`, `blockQuote`, `codeBlock`, `htmlBlock`, `list`, `listItem`, `footnoteDefinition`, `table`, `tableHead`, `tableRow`, `tableCell`, `emphasis`, `strong`, `strikethrough`, `link`, `image`, `text`, `code`, `html`, `inlineHtml`, `softBreak`, `hardBreak`, `thematicBreak`, `math`, `mathBlock`, `footnoteReference`, `taskListMarker`, `other`.

`node.data` by type:

| Type                                      | `data`                                             |
| ----------------------------------------- | -------------------------------------------------- |
| `heading`                                 | `level` (1 to 6), `setext`                         |
| `codeBlock`                               | `fenced`, `info`                                   |
| `list`                                    | `ordered`, and `start` for an ordered list         |
| `link`, `image`                           | `link` (the kind), `destination`, `title`, `label` |
| `footnoteDefinition`, `footnoteReference` | `label`                                            |
| `math`                                    | `display`                                          |
| `taskListMarker`                          | `checked`                                          |

`node.children` and `node.parent` walk the tree.

### Read the text of a node

`node.start` and `node.end` are UTF-8 byte offsets into the file, not string indexes.
Use `context.textOf(node)` for the node's source and `headingOf(context)(node).text` or `plainText(context)(node)` for its text without Markdown syntax.
`context.positionOf(offset)` turns a byte offset into a line and a UTF-16 column, both from 1.

### Report a finding

`context.report` takes a `message` and a place:

- `node`: line and column of the node's start
- `line`, and optionally `column` and `length`: an explicit place, which wins over `node`
- neither: line 1

`detail` adds text that the command prints in brackets after the message.
The severity comes from the config, never from the rule.

### Read options

Options are the second element of the rule's tuple in the config, on `context.options`.
Helpers in `@r_masseater/y8/rules` read one key and ignore a value of the wrong type: `numberOption({ key, fallback })` and `stringsOption({ key, fallback })` return the value or the fallback, `stringOption(key)` returns an Effect `Option`, and `stringListsOption(key)` returns the lists of strings in an array of arrays.
Each helper returns a function of the context, so call it inside `create`.

### Look at the repository

| Context member                    | Gives                                                                            |
| --------------------------------- | -------------------------------------------------------------------------------- |
| `filename`                        | the file's path from the repository root, with `/`                               |
| `frontmatter`                     | the parsed YAML frontmatter, or `undefined`                                      |
| `exists(path)`, `filesUnder(dir)` | whether git lists a file or directory, and the files git lists under a directory |
| `readText(path)`                  | a file's text, or `undefined`                                                    |
| `manifest`, `manifestOf(file)`    | the nearest `package.json` above the file, as `{ directory, data }`              |

Paths are relative to the repository root.
`linksOf`, `localTargetOf`, `headingsOf`, `sectionsOf` and `titleOf` in `@r_masseater/y8/rules` give the links, link targets, headings and sections the built-in presets use.

```ts
import { defineRule, linksOf, localTargetOf } from "@r_masseater/y8/rules";
import { Option } from "effect";

export const noLinksIntoSrc = defineRule({
  meta: { description: "Documents link to built files, not sources" },
  create: (context) => ({
    document: () => {
      for (const node of linksOf(context)) {
        const target = localTargetOf(context)(node);
        if (
          Option.isSome(target) &&
          target.value.startsWith("src/") &&
          context.exists(target.value)
        ) {
          context.report({
            node,
            message: `Link to ${target.value}; link the documentation instead`,
          });
        }
      }
    },
  }),
});
```

`localTargetOf` returns an Effect `Option` of the target resolved against the file's directory, without `#` or `?` parts.

### Test the rule with lint()

`lint` from `@r_masseater/y8` returns an Effect.
Give it the repository root, the Markdown files to lint, and in `projectFiles` every file the rule may look up.

```ts
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { lint } from "@r_masseater/y8";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { local } from "./markdown-rules.ts";

test("a long heading is reported", async () => {
  const root = mkdtempSync(join(tmpdir(), "rules-"));
  writeFileSync(join(root, "doc.md"), "# 見出し\n\n## これはとても長い日本語の見出しになります\n");

  const found = await Effect.runPromise(
    lint({
      root,
      files: ["doc.md"],
      projectFiles: ["doc.md"],
      config: {
        plugins: { local },
        rules: { "local/heading-length": ["error", { max: 10 }] },
      },
    }),
  );

  expect(found.filter((d) => d.rule === "local/heading-length").map((d) => d.line)).toEqual([3]);
});
```

`lint` ignores the `ignores` setting and lints every file in `files`.
A config naming a plugin that is not in `plugins` makes the Effect fail with a `Y8Error`.

## Common Mistakes

### HIGH: slicing `context.text` with node offsets

Wrong:

```ts
const text = context.text.slice(node.start, node.end);
```

Right:

```ts
const text = context.textOf(node);
```

The offsets count UTF-8 bytes, so in a file with any non-ASCII text before or inside the node, `context.text.slice` returns the wrong characters, and the rule miscounts or reports the wrong place.

### HIGH: calling `lint()` without `projectFiles`

`exists`, `filesUnder` and `manifest` see only the files in `files` and `projectFiles`.
Without `projectFiles`, a link to `src/index.ts` counts as missing and a rule that needs `package.json` finds none.
The `y8` command passes every file git lists, so a rule that passes in the command and fails in a test is missing these files.

### MEDIUM: expecting a registered rule to stay off until configured

Every rule of a registered plugin runs at `error` unless the config gives it another severity.
Set `"local/<rule>": "off"` for rules you do not want, or keep them in a plugin you do not register.

## Completion

1. A Vitest test calls `lint` with a fixture that breaks the rule and one that follows it, with `projectFiles` listing every file, and asserts the rule ID and line of each finding.
2. `vp exec y8` in the project prints the rule's findings with the ID `<plugin key>/<rule key>`.
3. A `<!-- y8-disable-next-line <plugin key>/<rule key> -->` comment above a finding silences it, which shows the ID is the one users will write.
