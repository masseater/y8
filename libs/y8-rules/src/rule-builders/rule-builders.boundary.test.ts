import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { definePlugin, y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import type { Rule } from "#/y8-types.ts";

import { bannedHeading, maxLines, noShouting, noTimeSensitive, titleRule } from "./index.ts";

const findingsOf = (checked: Rule, text: string): ReturnType<typeof lintFiles> =>
  lintFiles(y8(), {
    files: { "a.md": text },
    settings: {
      plugins: { local: definePlugin({ rules: { rule: checked } }) },
      rules: { "local/rule": "error" },
    },
  });

const reportedBy = Effect.fn(function* reportedBy(checked: Rule, text: string) {
  const findings = yield* findingsOf(checked, text);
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
    { name: "at the limit", max: 3, expected: [] },
    { name: "over the limit", max: 2, expected: ["a.md:3 local/rule"] },
  ])("maxLines counts the lines before the blank end: $name", ({ max, expected }) =>
    Effect.gen(function* lineCount() {
      const rule = maxLines({ max, description: "Short" });
      const found = yield* reportedBy(rule, THREE_LINES);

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
    { text: "2026年12月に出した。", expected: ["a.md:3 local/rule"] },
    { text: "Wait until 2027.", expected: ["a.md:3 local/rule"] },
    { text: "Wait until many leave.", expected: [] },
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

/** @hime5 y8-rules.test.rule-builders.demo-title */
const DEMO_TITLE = titleRule({ description: "Title", expected: () => Option.some("demo") });

layer(nodeServices)("what the built rules say", (it) => {
  it.effect.each([
    {
      name: "maxLines",
      rule: maxLines({ max: 2, description: "Short" }),
      text: THREE_LINES,
      message: "3 lines; keep it within 2",
    },
    {
      name: "titleRule",
      rule: DEMO_TITLE,
      text: "# other\n",
      message: "The title other is not demo",
    },
    {
      name: "titleRule without a title",
      rule: DEMO_TITLE,
      text: "Text.\n",
      message: "Start with a level 1 title",
    },
    {
      name: "noShouting",
      rule: noShouting(),
      text: "You MUST.\n",
      message: "Write the instruction plainly without capitals for emphasis",
    },
    {
      name: "noTimeSensitive",
      rule: noTimeSensitive(),
      text: "As of today.\n",
      message: "This wording expires; state what holds without a date",
    },
  ])("$name", ({ rule, text, message }) =>
    Effect.gen(function* said() {
      const findings = yield* findingsOf(rule, text);

      expect(
        pipe(
          findings,
          Arr.map((found) => found.message),
        ),
      ).toStrictEqual([message]);
    }),
  );
});

layer(nodeServices)("a titleRule that reads files", (it) => {
  it.effect("a titleRule that reads another file without saying so fails the run", () =>
    Effect.gen(function* undeclared() {
      const rule = titleRule({
        description: "Title",
        expected: (context) => Option.fromNullishOr(context.readText("title.txt")),
      });
      const failure = yield* findingsOf(rule, "# a\n").pipe(Effect.flip);

      expect(failure.message).toContain("readsOtherFiles: true");
    }),
  );
});
