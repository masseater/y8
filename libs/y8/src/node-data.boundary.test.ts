import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { installAll } from "@r_masseater/vpa";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { Array as Arr, Effect, ManagedRuntime, Record, Struct, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { definePlugin, defineRule, tag, y8 } from "./index.ts";
import { EVERY_NODE, EVERY_VISIT } from "./node-data.test.fixture.ts";
import type { Visit } from "./node-data.test.fixture.ts";

type ToolError = Effect.Error<typeof installAll>;

type Needs = Effect.Services<ReturnType<typeof lintFiles>>;

type NodeType = keyof ReturnType<typeof tag>;

/** @hime5 y8.test.node-data.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

const visited = (
  text: string,
  keysOf: (type: NodeType) => readonly (NodeType | `${NodeType}:exit`)[],
): Effect.Effect<readonly Visit[], ToolError, Needs> =>
  Effect.gen(function* visit() {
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
                (node: { readonly data: unknown }): void => {
                  seen.push([key, node.data]);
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

test("a rule gets every type of node with the data of its type", () =>
  Effect.gen(function* everyNode() {
    const seen = yield* visited(EVERY_NODE, (type) => [type]);

    expect(seen).toStrictEqual(EVERY_VISIT);
  }).pipe(services.runPromise));

test("the exit of a node comes after its children and before its next sibling", () =>
  Effect.gen(function* exits() {
    const seen = yield* visited("# *e*\n\n---\n", (type) => [type, `${type}:exit`]);

    expect(seen).toStrictEqual([
      ["document", {}],
      ["heading", { level: 1, setext: false }],
      ["emphasis", {}],
      ["text", { text: "e" }],
      ["text:exit", { text: "e" }],
      ["emphasis:exit", {}],
      ["heading:exit", { level: 1, setext: false }],
      ["thematicBreak", {}],
      ["thematicBreak:exit", {}],
      ["document:exit", {}],
    ]);
  }).pipe(services.runPromise));
