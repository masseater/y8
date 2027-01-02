import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { Array as Arr, Effect, Predicate, Record, Struct, pipe } from "effect";
import { expect } from "vite-plus/test";

import { definePlugin, defineRule, tag, y8 } from "./index.ts";
import { EVERY_NODE, EVERY_VISIT } from "./node-data.test.fixture.ts";
import type { Visit } from "./node-data.test.fixture.ts";

type NodeType = keyof ReturnType<typeof tag>;

const visited = Effect.fn(function* visited(
  text: string,
  keysOf: (type: NodeType) => readonly (NodeType | `${NodeType}:exit`)[],
) {
  const seen: Visit[] = [];
  const record = defineRule({
    meta: { description: "Records the nodes it visits" },
    create: () =>
      pipe(
        Struct.keys(tag()),
        Arr.flatMap(keysOf),
        Arr.map(
          (key) =>
            [
              key,
              (node: { readonly data: Readonly<Record<string, unknown>> }): void => {
                seen.push([key, pipe(node.data, Record.filter(Predicate.isNotUndefined))]);
              },
            ] as const,
        ),
        Record.fromEntries,
      ),
  });
  yield* lintFiles(y8(), {
    files: { "a.md": text },
    settings: {
      plugins: { local: definePlugin({ rules: { record } }) },
      rules: { "local/record": "error" },
    },
  });
  return seen;
});

layer(nodeServices)((it) => {
  it.effect("a rule gets every type of node with the data of its type", () =>
    Effect.gen(function* everyNode() {
      const seen = yield* visited(EVERY_NODE, (type) => [type]);

      expect(seen).toStrictEqual(EVERY_VISIT);
    }),
  );

  it.effect("a tag is the type of its node", () =>
    Effect.sync(() => {
      expect(Struct.keys(tag())).toStrictEqual(pipe(tag(), Record.values));
    }),
  );

  it.effect("the exit of a node comes after its children and before its next sibling", () =>
    Effect.gen(function* exits() {
      const seen = yield* visited("---\na: 1\n---\n\n# *e*\n\n---\n", (type) => [
        type,
        `${type}:exit`,
      ]);

      expect(seen).toStrictEqual([
        ["document", { frontMatter: "a: 1" }],
        ["heading", { level: 1, setext: false }],
        ["emphasis", {}],
        ["text", { value: "e" }],
        ["text:exit", { value: "e" }],
        ["emphasis:exit", {}],
        ["heading:exit", { level: 1, setext: false }],
        ["thematicBreak", {}],
        ["thematicBreak:exit", {}],
        ["document:exit", { frontMatter: "a: 1" }],
      ]);
    }),
  );
});
