import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { RULES_EXPECTED, RULES_REPOSITORY } from "./choose-markdown-rules.test.fixture.ts";
import { agnix, recommended } from "./index.ts";
import type { Y8Settings } from "./y8-settings.ts";

const findingsWith = Effect.fn(function* findingsWith(settings: Y8Settings) {
  const findings = yield* lintFiles(y8(), { files: RULES_REPOSITORY, settings });
  return pipe(
    findings,
    Arr.map(({ file, line, rule }) => `${file}:${String(line)} ${rule}`),
    Arr.sortBy(Str.Order),
  );
});

/** @hime5 y8-rules.test.skill-tasks.expected */
const EXPECTED = pipe(RULES_EXPECTED, Arr.sortBy(Str.Order));

/** @hime5 y8-rules.test.skill-tasks.solution */
const SOLUTION: Y8Settings = {
  extends: [recommended(), agnix()],
  rules: { "agnix/REF-001": "off" },
  overrides: [
    { files: ["docs/**"], rules: { "markdownlint/MD013": ["error", { line_length: 80 }] } },
  ],
};

layer(nodeServices)("skill task: choose-markdown-rules", (it) => {
  it.effect("the solution reports the long line in docs and the remaining agnix error", () =>
    Effect.gen(function* solution() {
      const found = yield* findingsWith(SOLUTION);

      expect(found).toStrictEqual(EXPECTED);
    }),
  );

  it.effect.each([
    {
      name: "a line length set at the top level",
      config: {
        ...SOLUTION,
        overrides: [],
        rules: { ...SOLUTION.rules, "markdownlint/MD013": ["error", { line_length: 80 }] },
      } satisfies Y8Settings,
      line: "notes.md:3 markdownlint/MD013",
      reported: true,
    },
    {
      name: "agnix left out",
      config: { ...SOLUTION, extends: [recommended()], rules: {} } satisfies Y8Settings,
      line: "skills/demo/SKILL.md:4 agnix/CC-SK-008",
      reported: false,
    },
    {
      name: "REF-001 left on",
      config: { ...SOLUTION, rules: {} } satisfies Y8Settings,
      line: "AGENTS.md:3 agnix/REF-001",
      reported: true,
    },
  ])("the grader rejects $name", ({ config, line, reported }) =>
    Effect.gen(function* mistake() {
      const found = yield* findingsWith(config);

      expect(found).not.toStrictEqual(EXPECTED);
      expect(found.includes(line)).toBe(reported);
    }),
  );
});
