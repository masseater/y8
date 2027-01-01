import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { definePlugin, y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import type { Rule } from "#/y8-types.ts";

import { bannedHeading, maxLines, noShouting, noTimeSensitive, titleRule } from "./index.ts";

const reportedBy = Effect.fn(function* reportedBy(checked: Rule, text: string, options = {}) {
  const findings = yield* lintFiles(y8(), {
    files: { "a.md": text },
    settings: {
      plugins: { local: definePlugin({ rules: { rule: checked } }) },
      rules: { "local/rule": ["error", options] },
    },
  });
  return pipe(
    findings,
    Arr.map(({ file, line, rule }) => `${file}:${String(line)} ${rule}`),
    Arr.sortBy(Str.Order),
  );
});

/** @hime5 y8-rules.test.rule-builders.three-lines */
const THREE_LINES = "# A\n\nText.\n\n\n";

layer(nodeServices)("bannedHeading and maxLines", (it) => {
  it.effect.each([/^faq$/iu, /^faq$/giu, /^faq$/iuy, /^faq$/giuy])(
    "bannedHeading reports every heading below the title that matches %s",
    (pattern) =>
      Effect.gen(function* everyHeading() {
        const rule = bannedHeading({
          pattern,
          description: "No FAQ",
          message: "answer in the text",
        });
        const found = yield* reportedBy(
          rule,
          "# FAQ\n\n## FAQ\n\n## faq\n\n### FAQ\n\n## FAQ for editors\n",
        );

        expect(found).toStrictEqual([
          "a.md:3 local/rule",
          "a.md:5 local/rule",
          "a.md:7 local/rule",
        ]);
      }),
  );

  it.effect.each([
    { name: "at the fallback", fallback: 3, expected: [] },
    { name: "over the fallback", fallback: 2, expected: ["a.md:3 local/rule"] },
    { name: "at max instead of the fallback", fallback: 1, options: { max: 3 }, expected: [] },
    {
      name: "over max instead of the fallback",
      fallback: 9,
      options: { max: 1 },
      expected: ["a.md:2 local/rule"],
    },
  ])("maxLines counts the lines before the blank end: $name", ({ fallback, options, expected }) =>
    Effect.gen(function* lineCount() {
      const rule = maxLines({ fallback, description: "Short" });
      const found = yield* reportedBy(rule, THREE_LINES, options);

      expect(found).toStrictEqual(expected);
    }),
  );
});

layer(nodeServices)("noShouting and noTimeSensitive", (it) => {
  it.effect(
    "noShouting reports words of emphasis in capitals, outside code and in no other case",
    () =>
      Effect.gen(function* shouting() {
        const found = yield* reportedBy(
          noShouting(),
          "# A\n\nYou MUST run it.\n\nThis is CRITICAL.\n\nYou must run it.\n\nSet `MUST` or MUSTARD.\n",
        );

        expect(found).toStrictEqual(["a.md:3 local/rule", "a.md:5 local/rule"]);
      }),
  );

  it.effect.each([
    { text: "It is slow as of today.", expected: ["a.md:3 local/rule"] },
    { text: "Wait until March.", expected: ["a.md:3 local/rule"] },
    { text: "Released in May 2026.", expected: ["a.md:3 local/rule"] },
    { text: "Released on 2026-05-01.", expected: ["a.md:3 local/rule"] },
    { text: "2026年5月に出した。", expected: ["a.md:3 local/rule"] },
    { text: "Wait until it ends.", expected: [] },
    { text: "You may see 2026 files.", expected: [] },
    { text: "Write `2026-05-01` there.", expected: [] },
  ])("noTimeSensitive finds wording that expires: $text", ({ text, expected }) =>
    Effect.gen(function* expiring() {
      const found = yield* reportedBy(noTimeSensitive(), `# A\n\n${text}\n`);

      expect(found).toStrictEqual(expected);
    }),
  );
});

layer(nodeServices)("titleRule", (it) => {
  it.effect.each([
    { name: "the expected title", text: "# demo\n", expected: [] },
    { name: "another title", text: "<!-- a -->\n\n# other\n", expected: ["a.md:3 local/rule"] },
    { name: "no title", text: "Text.\n\n# demo\n", expected: ["a.md:1 local/rule"] },
  ])("titleRule reads $name", ({ text, expected }) =>
    Effect.gen(function* title() {
      const rule = titleRule({ description: "Title", expected: () => Option.some("demo") });
      const found = yield* reportedBy(rule, text);

      expect(found).toStrictEqual(expected);
    }),
  );

  it.effect("titleRule accepts every title when it expects none", () =>
    Effect.gen(function* anyTitle() {
      const rule = titleRule({ description: "Title", expected: () => Option.none() });
      const found = yield* reportedBy(rule, "# other\n");

      expect(found).toStrictEqual([]);
    }),
  );
});
