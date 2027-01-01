import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { definePlugin, defineRule, y8 } from "./index.ts";

/** @hime5 y8.test.options.longest */
const LONGEST = 3;

/** @hime5 y8.test.options.max */
const MaxSchema = Schema.Finite.pipe(Schema.withDecodingDefaultKey(Effect.succeed(LONGEST)));

/** @hime5 y8.test.options.long-title */
const longTitle = defineRule({
  meta: { description: "Keeps lines short" },
  options: Schema.Struct({
    max: MaxSchema,
    unit: Schema.optionalKey(Schema.String),
  }),
  create: ({ options, report, text }) => ({
    document: (): void => {
      if (text.length > options.max) {
        report({ line: 1, message: `over ${String(options.max)} ${options.unit ?? "letters"}` });
      }
    },
  }),
});

/** @hime5 y8.test.options.plain */
const plain = defineRule({
  meta: { description: "Takes no options" },
  create: () => ({}),
});

const lintWith = (
  id: string,
  options: Readonly<Record<string, unknown>>,
): ReturnType<typeof lintFiles> =>
  lintFiles(y8(), {
    files: { "a.md": "# A title\n" },
    settings: {
      plugins: { local: definePlugin({ rules: { long: longTitle, plain } }) },
      rules: { [id]: ["error", options] },
    },
  });

layer(nodeServices)((it) => {
  it.effect.each([
    { given: "an option that is left out", options: {}, message: "over 3 letters" },
    {
      given: "every option",
      options: { max: 4, unit: "characters" },
      message: "over 4 characters",
    },
  ])("a rule reads $given as its schema decodes it", ({ options, message }) =>
    Effect.gen(function* readsOptions() {
      const found = yield* lintWith("local/long", options);

      expect(
        pipe(
          found,
          Arr.map((one) => one.message),
        ),
      ).toStrictEqual([message]);
    }),
  );

  it.effect.each([
    {
      given: "a name that the rule does not declare",
      id: "long",
      options: { most: 4 },
      name: "most",
    },
    { given: "a value of another type", id: "long", options: { max: "4" }, name: "max" },
    {
      given: "an option for a rule without options",
      id: "plain",
      options: { max: 4 },
      name: "max",
    },
  ])("$given fails the check before a file is read", ({ id, options, name }) =>
    Effect.gen(function* refusesOptions() {
      const failure = yield* Effect.flip(lintWith(`local/${id}`, options));

      expect(String(failure)).toContain(`local/${id}`);
      expect(String(failure)).toContain(name);
    }),
  );
});
