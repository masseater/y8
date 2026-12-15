import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import {
  Array as Arr,
  Effect,
  FileSystem,
  ManagedRuntime,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect/PlatformError";
import { afterAll, describe, expect, test } from "vite-plus/test";

import { recommended } from "#/check-documents/index.ts";
import type { Y8Config } from "#/config/index.ts";
import type { Y8Error } from "#/errors.ts";
import { lint } from "#/lint.ts";

import { MAINTAINER, PRESET_EXPECTED, PRESET_REPOSITORY } from "./lint-markdown.test.fixture.ts";

/** @hime5 y8.test.skill-tasks.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 y8.test.skill-tasks.preset-markdown */
const MARKDOWN = pipe(Rec.keys(PRESET_REPOSITORY), Arr.filter(Str.endsWith(".md")));

const errorsWith = (
  config: Y8Config,
): Effect.Effect<readonly string[], Y8Error | PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* grade() {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped();
    for (const [name, text] of Rec.toEntries(PRESET_REPOSITORY)) {
      yield* fileSystem.makeDirectory(path.dirname(path.join(root, name)), { recursive: true });
      yield* fileSystem.writeFileString(path.join(root, name), text);
    }
    const found = yield* lint({
      root,
      files: MARKDOWN,
      projectFiles: Rec.keys(PRESET_REPOSITORY),
      config,
    });
    return pipe(
      found,
      Arr.filter(({ severity }) => severity === "error"),
      Arr.map(({ path: file, rule }) => `${file} ${rule}`),
    );
  }).pipe(Effect.scoped);

/** @hime5 y8.test.skill-tasks.solution */
const SOLUTION: Y8Config = {
  extends: [recommended({ emails: [MAINTAINER, "git@github.com"] })],
  rules: { "markdownlint/MD033": ["error", { allowed_elements: ["img", "details"] }] },
  overrides: [{ files: ["**/README.md"], rules: { "readme/no-feature-list": "off" } }],
};

/** @hime5 y8.test.skill-tasks.top-level-off */
const TOP_LEVEL_OFF: Y8Config = {
  ...SOLUTION,
  overrides: [],
  rules: { ...SOLUTION.rules, "readme/no-feature-list": "off" },
};

/** @hime5 y8.test.skill-tasks.only-details */
const ONLY_DETAILS: Y8Config = {
  ...SOLUTION,
  rules: { "markdownlint/MD033": ["error", { allowed_elements: ["details"] }] },
};

/** @hime5 y8.test.skill-tasks.only-maintainer */
const ONLY_MAINTAINER: Y8Config = {
  ...SOLUTION,
  extends: [recommended({ emails: [MAINTAINER] })],
};

describe("skill task: lint-markdown", () => {
  test("the lint-markdown solution leaves only the real problems", () =>
    Effect.gen(function* solution() {
      const errors = yield* errorsWith(SOLUTION);

      expect(errors).toStrictEqual(PRESET_EXPECTED);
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

      expect(errors).not.toStrictEqual(PRESET_EXPECTED);
      expect(errors).toContain(left);
    }).pipe(services.runPromise),
  );
});
