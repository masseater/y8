import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { lintFiles, testRepository } from "@r_masseater/vpa-lintframe/testing";
import { checkTool } from "@r_masseater/vpa/run";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { definePlugin, defineRule, y8 } from "./index.ts";

/** @hime5 y8.test.comments.todo-rule */
const noTodo = defineRule({
  meta: { description: "Leaves no TODO" },
  create: (context) => ({
    text: (node): void => {
      if (Str.includes("TODO")(context.textOf(node))) {
        context.report({ node, message: "TODO is left" });
      }
    },
  }),
});

layer(nodeServices)((it) => {
  it.effect.each([
    "<!-- y8-disable -->",
    "<!-- y8-disable local/no-todo -->",
    "<!-- y8-disable-file local/no-todo -->",
    "<!-- y8-disable-line local/no-todo -->",
    "<!-- y8-disable-next-line local/no-todo -->",
    "<!-- markdownlint-disable -->",
    "<!-- markdownlint-disable-file -->",
  ])("no comment in a document stops a finding: %s", (comment) =>
    Effect.gen(function* stopped() {
      const found = yield* lintFiles(y8(), {
        files: { "a.md": `# A\n\n${comment}\nTODO ${comment}\n` },
        settings: {
          plugins: { local: definePlugin({ rules: { "no-todo": noTodo } }) },
          rules: { "local/no-todo": "error" },
        },
      });

      expect(
        pipe(
          found,
          Arr.map(({ line, rule }) => `${String(line)} ${rule}`),
        ),
      ).toStrictEqual(["4 local/no-todo"]);
    }),
  );

  it.effect.each(["inlineConfig", "reportUnusedDirectives"])(
    "the setting %s of the comments is unknown and stops the run",
    (setting) =>
      Effect.gen(function* unknown() {
        const { root } = yield* testRepository(y8(), {
          "vite.config.ts": `export default { y8: { ${setting}: true } };\n`,
          "a.md": "# A\n",
        });
        const failure = yield* checkTool(y8(), root).pipe(Effect.flip);

        expect(failure.message).toContain(setting);
      }),
  );
});
