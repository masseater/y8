---
name: write-markdown-rules
description: Use when a project needs a Markdown check that markdownlint's rules do not cover and wants it as a TypeScript rule run by @r_masseater/y8, such as limiting heading length, requiring a section, or checking links against the files in the repository, and when testing such a rule from code. Covers defineRule and definePlugin, the visitors and node data of the Markdown tree, reading options, reporting positions, the helpers of @r_masseater/y8, and what the rule can see of the repository. For turning rules on and off in vite.config.ts, use the lint-markdown skill of the same package.
---

# write-markdown-rules

A y8 rule is a TypeScript object with `meta` and `create`.
`create` gets the context of one file and returns visitors keyed by node type.
Rules are grouped in a plugin, and the plugin is registered under a key in the `y8` config.

## 前提

- <skill:@r_masseater/y8#lint-markdown> for the `y8` key, rule ids, options and overrides

## Setup

Write the rules in their own module and import it from `vite.config.ts`.

```ts
// markdown-rules.ts
import { definePlugin, defineRule, headingOf, numberOption } from "@r_masseater/y8";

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
import { defineConfig } from "@r_masseater/vpa";
import { y8 } from "@r_masseater/y8";

import { local } from "./markdown-rules.ts";

export default defineConfig({
  y8: {
    plugins: { local },
    rules: { "local/heading-length": ["error", { max: 60 }] },
  },
  run: { tasks: { y8: y8().task } },
});
```

The rule's ID is `<plugin key>/<rule key>`, here `local/heading-length`.
Check: `vp run y8` prints `local/heading-length` findings for headings over 60 characters.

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
A rule has no severity: it is on as `"error"` or off.

When only one correction is possible, add `fix: { start, end, text }`, and `vp run y8 --fix` replaces that part of the file with `text`.
`start` and `end` are byte offsets like those of a node, and equal offsets insert.
Write `\n` for a line break; y8 keeps the line breaks and the byte order mark of the file.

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
import { defineRule, linksOf, localTargetOf } from "@r_masseater/y8";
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

### Test the rule with the linter

`checkRepository` of `@r_masseater/y8` lints the files that git lists in a directory.
Write the fixture files into a temporary directory, run `git init` there, and give it the key, the root, the settings and no arguments.

```ts
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { NodeServices } from "@effect/platform-node";
import { checkRepository } from "@r_masseater/y8";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { local } from "./markdown-rules.ts";

test("a long heading is reported", async () => {
  const root = mkdtempSync(join(tmpdir(), "rules-"));
  writeFileSync(join(root, "doc.md"), "# 見出し\n\n## これはとても長い日本語の見出しになります\n");
  execFileSync("git", ["init", "-q"], { cwd: root });

  const outcome = await Effect.runPromise(
    checkRepository({
      key: "y8",
      root,
      configFiles: [],
      settings: {
        plugins: { local },
        rules: { "local/heading-length": ["error", { max: 10 }] },
      },
      arguments: [],
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  expect(outcome.findings.map((finding) => finding.line)).toEqual([3]);
});
```

A settings object naming a rule id that no plugin has makes the Effect fail.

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

### MEDIUM: expecting a rule to run when the config only registers its plugin

Registering a plugin runs nothing.
A rule runs when `rules` or an extended config gives it `"error"`.

### MEDIUM: reading other files without `readsOtherFiles`

y8 remembers the findings of a file until the file or its rules change.
A rule that reads `manifest` or calls `exists`, `filesUnder`, `readText` or `manifestOf` must set `meta: { description, readsOtherFiles: true }`, so that y8 runs it again when those files change.
Without it, y8 fails and names the rule.

## Completion

1. A Vitest test calls `checkRepository` with a fixture that breaks the rule and one that follows it, and asserts the rule id and line of each finding.
2. `vp run y8` in the project prints the rule's findings with the id `<plugin key>/<rule key>`.
3. A `<!-- y8-disable-next-line <plugin key>/<rule key> -->` comment above a finding silences it, which shows the id is the one users will write.

## 出典

- [types.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8/src/config/types.ts)
- [run.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8/src/run-rules/run.ts)
- [document.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8/src/run-rules/document.ts)
- [project.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8/src/read-project/project.ts)
- [markdown.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8/src/markdown.ts)
- [general-rules.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8-rules/src/general-rules.ts)
- [lint.test.ts](https://github.com/masseater/y8/blob/08899d46c12f66f2317ea3f428c3adfdf317f62c/libs/y8/src/lint.test.ts)
