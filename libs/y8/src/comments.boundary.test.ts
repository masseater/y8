import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { lintFiles, testRepository } from "@r_masseater/vpa-lintframe/testing";
import { checkTool } from "@r_masseater/vpa/run";
import { Array as Arr, Effect, ManagedRuntime, String as Str, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { definePlugin, defineRule, y8 } from "./index.ts";

/** @hime5 y8.test.comments.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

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

test.each([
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
  }).pipe(services.runPromise),
);

test.each(["inlineConfig", "reportUnusedDirectives"])(
  "the setting %s of the comments is unknown and stops the run",
  (setting) =>
    Effect.gen(function* unknown() {
      const { root } = yield* testRepository(y8(), {
        "vite.config.ts": `export default { y8: { ${setting}: true } };\n`,
        "a.md": "# A\n",
      });
      const failure = yield* checkTool(y8(), root).pipe(Effect.flip);

      expect(failure.message).toContain(setting);
    }).pipe(Effect.scoped, services.runPromise),
);
