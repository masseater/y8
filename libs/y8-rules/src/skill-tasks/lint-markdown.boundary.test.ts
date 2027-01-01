import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { installAll } from "@r_masseater/vpa";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, ManagedRuntime, String as Str, pipe } from "effect";
import { afterAll, describe, expect, test } from "vite-plus/test";

import { recommended } from "#/index.ts";

import { MAINTAINER, PRESET_EXPECTED, PRESET_REPOSITORY } from "./lint-markdown.test.fixture.ts";

type ToolError = Effect.Error<typeof installAll>;

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

type Needs = Effect.Services<ReturnType<typeof lintFiles>>;

/** @hime5 y8-rules.test.skill-tasks.lint-markdown-services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 y8-rules.test.skill-tasks.lint-markdown-expected */
const EXPECTED = pipe(PRESET_EXPECTED, Arr.sortBy(Str.Order));

const errorsWith = (settings: Y8Settings): Effect.Effect<readonly string[], ToolError, Needs> =>
  lintFiles(y8(), { files: PRESET_REPOSITORY, settings }).pipe(
    Effect.map((found) =>
      pipe(
        found,
        Arr.map(({ file, rule }) => `${file} ${rule}`),
        Arr.sortBy(Str.Order),
      ),
    ),
  );

/** @hime5 y8-rules.test.skill-tasks.lint-markdown-solution */
const SOLUTION: Y8Settings = {
  extends: [recommended({ emails: [MAINTAINER, "git@github.com"] })],
  rules: { "markdownlint/MD033": ["error", { allowed_elements: ["img", "details"] }] },
  overrides: [{ files: ["**/README.md"], rules: { "readme/no-feature-list": "off" } }],
};

/** @hime5 y8-rules.test.skill-tasks.lint-markdown-top-level-off */
const TOP_LEVEL_OFF: Y8Settings = {
  ...SOLUTION,
  overrides: [],
  rules: { ...SOLUTION.rules, "readme/no-feature-list": "off" },
};

/** @hime5 y8-rules.test.skill-tasks.lint-markdown-only-details */
const ONLY_DETAILS: Y8Settings = {
  ...SOLUTION,
  rules: { "markdownlint/MD033": ["error", { allowed_elements: ["details"] }] },
};

/** @hime5 y8-rules.test.skill-tasks.lint-markdown-only-maintainer */
const ONLY_MAINTAINER: Y8Settings = {
  ...SOLUTION,
  extends: [recommended({ emails: [MAINTAINER] })],
};

describe("skill task: lint-markdown", () => {
  test("the lint-markdown solution leaves only the real problems", () =>
    Effect.gen(function* solution() {
      const errors = yield* errorsWith(SOLUTION);

      expect(errors).toStrictEqual(EXPECTED);
    }).pipe(services.runPromise));

  test.each([
    {
      name: "readme rule off at the top level",
      config: TOP_LEVEL_OFF,
      left: "README.md readme/no-feature-list",
    },
    { name: "MD033 without img", config: ONLY_DETAILS, left: "docs/guide.md markdownlint/MD033" },
    {
      name: "emails without the defaults",
      config: ONLY_MAINTAINER,
      left: "docs/guide.md docs/no-email",
    },
  ])("the grader rejects $name", ({ config, left }) =>
    Effect.gen(function* mistake() {
      const errors = yield* errorsWith(config);

      expect(errors).not.toStrictEqual(EXPECTED);
      expect(errors).toContain(left);
    }).pipe(services.runPromise),
  );
});
