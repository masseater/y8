import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { installAll } from "@r_masseater/vpa";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, ManagedRuntime, String as Str, pipe } from "effect";
import { afterAll, describe, expect, test } from "vite-plus/test";

import { agnix, recommended } from "#/index.ts";

import { RULES_EXPECTED, RULES_REPOSITORY } from "./choose-markdown-rules.test.fixture.ts";

type ToolError = Effect.Error<typeof installAll>;

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

type Needs = Effect.Services<ReturnType<typeof lintFiles>>;

/** @hime5 y8-rules.test.skill-tasks.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

const findingsWith = (settings: Y8Settings): Effect.Effect<readonly string[], ToolError, Needs> =>
  lintFiles(y8(), { files: RULES_REPOSITORY, settings }).pipe(
    Effect.map((found) =>
      pipe(
        found,
        Arr.map(({ file, line, rule }) => `${file}:${String(line)} ${rule}`),
        Arr.sortBy(Str.Order),
      ),
    ),
  );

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

describe("skill task: choose-markdown-rules", () => {
  test("the solution reports the long line in docs and the remaining agnix error", () =>
    Effect.gen(function* solution() {
      const found = yield* findingsWith(SOLUTION);

      expect(found).toStrictEqual(EXPECTED);
    }).pipe(services.runPromise));

  test.each([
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
    }).pipe(services.runPromise),
  );
});
