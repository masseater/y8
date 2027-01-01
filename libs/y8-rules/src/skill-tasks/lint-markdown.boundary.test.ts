import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { recommended } from "#/index.ts";
import type { Y8Settings } from "#/y8-types.ts";

import { MAINTAINER, PRESET_EXPECTED, PRESET_REPOSITORY } from "./lint-markdown.test.fixture.ts";

/** @hime5 y8-rules.test.skill-tasks.lint-markdown-expected */
const EXPECTED = pipe(PRESET_EXPECTED, Arr.sortBy(Str.Order));

const errorsWith = Effect.fn(function* errorsWith(settings: Y8Settings) {
  const findings = yield* lintFiles(y8(), { files: PRESET_REPOSITORY, settings });
  return pipe(
    findings,
    Arr.map(({ file, line, rule }) => `${file}:${String(line)} ${rule}`),
    Arr.sortBy(Str.Order),
  );
});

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

layer(nodeServices)("skill task: lint-markdown", (it) => {
  it.effect("the lint-markdown solution leaves only the real problems", () =>
    Effect.gen(function* solution() {
      const errors = yield* errorsWith(SOLUTION);

      expect(errors).toStrictEqual(EXPECTED);
    }),
  );

  it.effect("the check refuses a readme rule that is off at the top level only", () =>
    Effect.gen(function* refusal() {
      const failure = yield* Effect.flip(errorsWith(TOP_LEVEL_OFF));

      expect(String(failure)).toContain("readme/no-feature-list");
    }),
  );

  it.effect.each([
    { name: "MD033 without img", config: ONLY_DETAILS, left: "docs/guide.md:3 markdownlint/MD033" },
    {
      name: "emails without the defaults",
      config: ONLY_MAINTAINER,
      left: "docs/guide.md:11 docs/no-email",
    },
  ])("the grader rejects $name", ({ config, left }) =>
    Effect.gen(function* mistake() {
      const errors = yield* errorsWith(config);

      expect(errors).not.toStrictEqual(EXPECTED);
      expect(errors).toContain(left);
    }),
  );
});
