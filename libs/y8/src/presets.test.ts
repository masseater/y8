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
import { afterAll, expect, test } from "vite-plus/test";

import type { Diagnostic, Y8Config } from "#/config/index.ts";
import type { Y8Error } from "#/errors.ts";
import { lint } from "#/lint.ts";

import { recommended } from "./presets.ts";

/**
 * Node file system and path runtime shared by the preset tests.
 * @hime5 y8.test.presets.services
 */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/**
 * Recommended preset that the repository fixtures are linted with by default.
 * @hime5 y8.test.presets.recommended
 */
const RECOMMENDED: Y8Config = recommended();

/** Writes files into a temporary repository and lints its Markdown with a config. */
const lintRepository = (
  files: Readonly<Record<string, string>>,
  config: Y8Config = RECOMMENDED,
): Effect.Effect<
  readonly Diagnostic[],
  Y8Error | PlatformError,
  FileSystem.FileSystem | Path.Path
> =>
  Effect.gen(function* fixture() {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped();
    for (const [name, text] of Rec.toEntries(files)) {
      yield* fileSystem.makeDirectory(path.dirname(path.join(root, name)), { recursive: true });
      yield* fileSystem.writeFileString(path.join(root, name), text);
    }
    const markdown = pipe(Rec.keys(files), Arr.filter(Str.endsWith(".md")));
    return yield* lint({
      root,
      files: markdown,
      projectFiles: Rec.keys(files),
      config,
    });
  }).pipe(Effect.scoped);

/** Lists each error finding as its path and rule. */
const errorsOf = (diagnostics: readonly Diagnostic[]): readonly string[] =>
  pipe(
    diagnostics,
    Arr.filter(({ severity }) => severity === "error"),
    Arr.map(({ path, rule }) => `${path} ${rule}`),
  );

/**
 * Manifest of a published package that ships only dist.
 * @hime5 y8.test.presets.package-manifest
 */
const PACKAGE = `{ "name": "@scope/demo", "files": ["dist"] }`;

/**
 * Readme that meets every readme rule of the preset.
 * @hime5 y8.test.presets.readme
 */
const README =
  "# @scope/demo\n\nDemo does one thing.\n\n```sh\nnpm i @scope/demo\n```\n\nThe package ships agent skills for coding agents.\n";

/**
 * Root AGENTS.md in the expected shape with stack, commands and rules sections.
 * @hime5 y8.test.presets.root-agents
 */
const ROOT_AGENTS =
  "# demo\n\nDemo repository.\n\n## Tech stack\n\nTypeScript.\n\n## Commands\n\n```sh\nvp check\n```\n\n## Rules\n\n- Keep it short.\n";

/**
 * Skill file with valid frontmatter and a purpose section.
 * @hime5 y8.test.presets.skill
 */
const SKILL =
  "---\nname: demo\ndescription: Demonstrates the preset.\n---\n\n# demo\n\n## Purpose\n\nShow the shape.\n";

test("documents that follow the preset pass", () =>
  Effect.gen(function* passing() {
    const diagnostics = yield* lintRepository({
      "package.json": PACKAGE,
      "README.md": README,
      "AGENTS.md": ROOT_AGENTS,
      "skills/demo/SKILL.md": SKILL,
      "dist/index.js": "",
    });

    expect(errorsOf(diagnostics)).toStrictEqual([]);
  }).pipe(services.runPromise));

/**
 * Repository whose documents each break a different rule, to check which rules apply to which file
 * kind.
 * @hime5 y8.test.presets.failing-tree
 */
const FAILING: Readonly<Record<string, string>> = {
  "package.json": PACKAGE,
  "README.md":
    "# demo\n\nOne. Two. Three.\n\n## Features\n\n[guide](docs/guide.md)\n\n[missing](nothing.md)\n",
  "docs/guide.md": "# Guide\n",
  "AGENTS.md": "Plain text with no title.\n\n## Testing\n\nRun tests.\n",
  "pkg/AGENTS.md":
    "# pkg\n\nThe pkg workspace.\n\n## Notes\n\nUse the `other-skill` skill. Edit `src/gone.ts`.\n\nテストを書く。\n",
  "pkg/src/index.ts": "",
  "skills/demo/SKILL.md":
    "---\nname: Demo\ndescription: I help you.\n---\n\n# demo\n\n## When to use\n\nAlways.\n",
  "skills/other-skill/SKILL.md":
    "---\nname: other-skill\ndescription: Another skill.\n---\n\n# other-skill\n\n## Purpose\n\nAnother.\n",
};

test("each file kind gets its own rules, and agent documents are left to mdlct", () =>
  Effect.gen(function* failing() {
    const diagnostics = yield* lintRepository(FAILING);

    expect(errorsOf(diagnostics)).toStrictEqual([
      "AGENTS.md markdownlint/MD041",
      "README.md readme/summary",
      "README.md readme/usage",
      "README.md readme/agent-skills",
      "README.md readme/title",
      "README.md readme/no-feature-list",
      "README.md readme/no-unshipped-links",
      "README.md docs/link-target-exists",
    ]);
  }).pipe(services.runPromise));

/** Lints a readme alone and keeps only its summary and inline HTML errors. */
const readmeErrors = (
  text: string,
): Effect.Effect<readonly string[], Y8Error | PlatformError, FileSystem.FileSystem | Path.Path> =>
  lintRepository({ "package.json": PACKAGE, "README.md": text, "dist/index.js": "" }).pipe(
    Effect.map((diagnostics) =>
      pipe(
        errorsOf(diagnostics),
        Arr.filter((line) => line === "README.md readme/summary" || Str.includes("MD033")(line)),
      ),
    ),
  );

/**
 * Readme text after the title, placed under a logo to test summary detection.
 * @hime5 y8.test.presets.readme-body
 */
const BODY =
  "Demo does one thing.\n\n```sh\nnpm i @scope/demo\n```\n\nThe package ships agent skills for coding agents.\n";

/**
 * Logo written as an HTML image tag under a readme title.
 * @hime5 y8.test.presets.html-logo
 */
const HTML_LOGO = '<img src="logo.svg" alt="demo logo" width="256">';

/**
 * Logo written as a Markdown image under a readme title.
 * @hime5 y8.test.presets.markdown-logo
 */
const MARKDOWN_LOGO = "![demo logo](logo.svg)";

test.each([
  { logo: HTML_LOGO, expected: [] },
  { logo: MARKDOWN_LOGO, expected: [] },
  { logo: `${HTML_LOGO}\n\n## Usage`, expected: ["README.md readme/summary"] },
  { logo: `${MARKDOWN_LOGO}\n\n## Usage`, expected: ["README.md readme/summary"] },
])("a logo under the title is allowed but not taken for the summary: $logo", ({ logo, expected }) =>
  Effect.gen(function* logoUnderTitle() {
    const errors = yield* readmeErrors(`# @scope/demo\n\n${logo}\n\n${BODY}`);

    expect(errors).toStrictEqual(expected);
  }).pipe(services.runPromise),
);

test("inline HTML other than images is still reported", () =>
  Effect.gen(function* otherHtml() {
    const errors = yield* readmeErrors(
      `# @scope/demo\n\n${BODY}\n<details><summary>More</summary>Text.</details>\n`,
    );

    expect(errors).toStrictEqual(["README.md markdownlint/MD033", "README.md markdownlint/MD033"]);
  }).pipe(services.runPromise));

/**
 * Japanese sentence far past eighty columns that the preset must not report for its length.
 * @hime5 y8.test.presets.japanese-long-line
 */
const ONE_SENTENCE_LINE =
  "この文は日本語を 1 文 1 行で書くリポジトリの段落を表し、80 桁を大きく超えても折り返さずに 1 行のまま書き切ることを、プリセットが行の長さの規則で咎めないことを確かめるためにある。";

/**
 * English sentence far past eighty columns that the preset must not report for its length.
 * @hime5 y8.test.presets.english-long-line
 */
const ENGLISH_LINE =
  "Write each sentence on its own line and never wrap it at eighty columns, because a wrapped sentence splits across lines and every later edit reflows the whole paragraph into a noisy diff.";

test("a long line is not reported, because documents keep one sentence per line", () =>
  Effect.gen(function* longLine() {
    const diagnostics = yield* lintRepository({
      "package.json": PACKAGE,
      "README.md": `${README}\n${ONE_SENTENCE_LINE}\n`,
      "AGENTS.md": `${ROOT_AGENTS}- ${ENGLISH_LINE}\n`,
      "dist/index.js": "",
    });

    expect(errorsOf(diagnostics)).toStrictEqual([]);
  }).pipe(services.runPromise));

test("a github: or npm: link must be written in a form that can be looked up", () =>
  Effect.gen(function* pointers() {
    const diagnostics = yield* lintRepository({
      "package.json": PACKAGE,
      "README.md": README,
      "AGENTS.md": ROOT_AGENTS,
      "docs/pointers.md":
        "# Pointers\n\n[ok](github:o/r/libs/a.ts#Name) and [ok](npm:effect@4.0.0).\n\n[line](github:o/r/a.ts#L10)\n\n[range](npm:effect@^4)\n",
    });

    expect(
      pipe(
        diagnostics,
        Arr.filter(({ rule }) => rule === "docs/source-reference"),
        Arr.map(({ path, line }) => `${path}:${String(line)}`),
      ),
    ).toStrictEqual(["docs/pointers.md:5", "docs/pointers.md:7"]);
  }).pipe(services.runPromise));
