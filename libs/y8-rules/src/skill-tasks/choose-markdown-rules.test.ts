import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { ToolError } from "@r_masseater/vpa";
import type { Y8Settings } from "@r_masseater/y8";
import { Array as Arr, Effect, ManagedRuntime, String as Str, pipe } from "effect";
import { afterAll, describe, expect, test } from "vite-plus/test";

import { agnix, recommended } from "#/index.ts";
import { checkRepository } from "#/repository.test.fixture.ts";
import type { Needs } from "#/repository.test.fixture.ts";

import { RULES_EXPECTED, RULES_REPOSITORY } from "./choose-markdown-rules.test.fixture.ts";

/** @hime5 y8-rules.test.skill-tasks.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

const findingsWith = (settings: Y8Settings): Effect.Effect<readonly string[], ToolError, Needs> =>
  checkRepository(RULES_REPOSITORY, settings).pipe(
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
  rules: { "agnix/AS-004": "off" },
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
      config: { ...SOLUTION, extends: [recommended()] } satisfies Y8Settings,
      line: "skills/demo/SKILL.md:2 agnix/AS-017",
      reported: false,
    },
    {
      name: "AS-004 left on",
      config: { ...SOLUTION, rules: {} } satisfies Y8Settings,
      line: "skills/demo/SKILL.md:2 agnix/AS-004",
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
