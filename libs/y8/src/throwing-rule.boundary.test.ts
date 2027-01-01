import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { Effect, Function as Fn, String as Str } from "effect";
import { expect } from "vite-plus/test";

import { definePlugin, defineRule, y8 } from "./index.ts";

/** @hime5 y8.test.throwing-rule.bad-word */
const BAD_WORD = "bad";

const throwOn = (text: string): void => {
  if (Str.includes(BAD_WORD)(text)) {
    throw new TypeError("no such word");
  }
};

/** @hime5 y8.test.throwing-rule.in-create */
const inCreate = defineRule({
  meta: { description: "Throws before it visits" },
  create: ({ text }) => {
    throwOn(text);
    return {};
  },
});

/** @hime5 y8.test.throwing-rule.in-visitor */
const inVisitor = defineRule({
  meta: { description: "Throws at a paragraph" },
  create: (context) => ({
    paragraph: (node): void => {
      throwOn(context.textOf(node));
    },
  }),
});

/** @hime5 y8.test.throwing-rule.quiet */
const quiet = defineRule({
  meta: { description: "Reports nothing" },
  create: () => ({ paragraph: Fn.constVoid, "document:exit": Fn.constVoid }),
});

layer(nodeServices)((it) => {
  it.effect.each([
    { place: "before it visits a node", id: "local/in-create" },
    { place: "at a node", id: "local/in-visitor" },
  ])("a rule that throws $place is named with the document", ({ id }) =>
    Effect.gen(function* names() {
      const failure = yield* Effect.flip(
        lintFiles(y8(), {
          files: { "a.md": "good\n", "b.md": "bad\n", "c.md": "good\n" },
          settings: {
            plugins: {
              local: definePlugin({
                rules: { "a-quiet": quiet, "in-create": inCreate, "in-visitor": inVisitor, quiet },
              }),
            },
            rules: { "local/a-quiet": "error", [id]: "error", "local/quiet": "error" },
          },
        }),
      );

      expect(String(failure)).toContain(`${id} が b.md で失敗した: TypeError: no such word`);
    }),
  );
});
