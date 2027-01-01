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
import { definePlugin, defineRule, headingOf } from "@r_masseater/y8";
import { Effect, Schema } from "effect";

const segmenter = new Intl.Segmenter();

const headingLength = defineRule({
  meta: { description: "Headings stay short" },
  options: Schema.Struct({
    max: Schema.Finite.pipe(Schema.withDecodingDefaultKey(Effect.succeed(40))),
  }),
  create: (context) => {
    const { max } = context.options;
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
`text` also runs for the text in a code block, so a rule about prose loops over `proseNodes(context)` in `document` instead: the `text` nodes outside code.

Node types: `document`, `paragraph`, `heading`, `blockQuote`, `codeBlock`, `htmlBlock`, `list`, `listItem`, `footnoteDefinition`, `table`, `tableHead`, `tableRow`, `tableCell`, `emphasis`, `strong`, `strikethrough`, `link`, `image`, `text`, `code`, `html`, `inlineHtml`, `softBreak`, `hardBreak`, `thematicBreak`, `math`, `mathBlock`, `footnoteReference`, `taskListMarker`, `other`.

`node.data` by type:

| Type                                      | `data`                                             |
| ----------------------------------------- | -------------------------------------------------- |
| `heading`                                 | `level` (1 to 6), `setext`                         |
| `codeBlock`                               | `fenced`, `info`                                   |
| `text`, `code`                            | `text`: without Markdown syntax, entities decoded  |
| `list`                                    | `ordered`, and `start` for an ordered list         |
| `link`, `image`                           | `link` (the kind), `destination`, `title`, `label` |
| `footnoteDefinition`, `footnoteReference` | `label`                                            |
| `math`                                    | `display`                                          |
| `taskListMarker`                          | `checked`                                          |

The type of `data` follows `node.type`: a visitor gets the `data` of its key, and for any other node compare `node.type` with a member of `tag()` before you read `data`.

`node.children` and `node.parent` walk the tree.

### Read the text of a node

`node.start` and `node.end` are UTF-8 byte offsets into the file, not string indexes.
Use `context.textOf(node)` for the node's source and `headingOf(context)(node).text` or `plainText(context)(node)` for its text without Markdown syntax.
In `plainText` a line break inside a paragraph is a space.
`context.positionOf(offset)` turns a byte offset into a line and a UTF-16 column, both from 1.

### Report a finding

`context.report` takes a `message` and a place:

- `node`: line and column of the node's start
- `line`, and optionally `column` and `length`: an explicit place, which wins over `node`
- neither: line 1

`detail` adds text that the command prints in brackets after the message.
A rule has no severity: it is on as `"error"` or off.
A rule that throws ends the check with its id, the file and the error.

When only one correction is possible, add `fix: { start, end, text }`, and `vp run y8 --fix` replaces that part of the file with `text`.
`start` and `end` are byte offsets like those of a node, and equal offsets insert.
Write `\n` for a line break; y8 keeps the line breaks and the byte order mark of the file.

### Declare options

Options are the second element of the rule's tuple in the config.
A rule declares them next to `meta` as `options: Schema.Struct({ ... })` with `Schema` of Effect, and `create` gets the decoded values, with their types, on `context.options`.
Write a default with `Schema.withDecodingDefaultKey`, and an option that may be left out with `Schema.optionalKey`.
A rule without `options` takes none.
A name that the struct does not have, a value of another type or a missing option fails the check before y8 reads a file, so `create` has nothing to check.

### Look at the repository

| Context member                    | Gives                                                                            |
| --------------------------------- | -------------------------------------------------------------------------------- |
| `filename`                        | the file's path from the repository root, with `/`                               |
| `frontmatter`                     | the parsed YAML frontmatter, or `undefined`                                      |
| `exists(path)`, `filesUnder(dir)` | whether git lists a file or directory, and the files git lists under a directory |
| `readText(path)`                  | a file's text, or `undefined` when no text file has that path                    |
| `manifest`, `manifestOf(file)`    | the nearest `package.json` above the file, as `{ directory, data }`              |

Paths are relative to the repository root.
`proseNodes`, `linksOf`, `localTargetOf`, `headingsOf`, `sectionsOf` and `titleOf` of `@r_masseater/y8` give the prose, links, link targets, headings and sections the built-in presets use.
`sectionNamed(names)(context)` gives the first section with a level-2 heading of one of these names in any case, and `ownPackage(context)` the `package.json` in the file's own directory as `{ directory, data }`, where `manifest` may come from a directory above.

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

`lintFiles` of `@r_masseater/vpa-lintframe/testing`, which every linter of the frame shares, writes the given files into a temporary Git repository, lints them with the given settings, and returns the findings.

```ts
import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { local } from "./markdown-rules.ts";

test("a long heading is reported", () =>
  lintFiles(y8(), {
    files: { "doc.md": "# 見出し\n\n## これはとても長い日本語の見出しになります\n" },
    settings: {
      plugins: { local },
      rules: { "local/heading-length": ["error", { max: 10 }] },
    },
  }).pipe(
    Effect.map((findings) => {
      expect(findings.map((finding) => finding.line)).toEqual([3]);
    }),
    Effect.provide(nodeServices),
    Effect.runPromise,
  ));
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

A rule that reads `manifest` or calls `exists`, `filesUnder`, `readText` or `manifestOf` must set `meta: { description, readsOtherFiles: true }`.
Without it, y8 fails and names the rule.

y8 remembers the findings of a file until the file, its rules or what the rules looked at through these members change.
`filesUnder(dir)` looks at the whole directory, so a rule that calls `filesUnder("")` runs again after any file appears or goes away.

### HIGH: reading a file without the context

A rule that takes a file from `node:fs`, or an answer from the environment or the clock, gets its old findings back after that changes, because y8 only sees what goes through the context.
Use `readText`, `exists`, `filesUnder` and `manifestOf`.

## Completion

1. A Vitest test calls `lintFiles` with a file that breaks the rule and one that follows it, and asserts the rule id and line of each finding.
2. `vp run y8` in the project prints the rule's findings with the id `<plugin key>/<rule key>`.
