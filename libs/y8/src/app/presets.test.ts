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

import { lint } from "#/app/lint.ts";
import type { Diagnostic, Y8Config } from "#/shared/config/index.ts";
import type { Y8Error } from "#/shared/lib/errors.ts";

import { readme, recommended } from "./presets.ts";

const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

const RECOMMENDED: Y8Config = recommended({
  agents: {
    sections: [["Tech stack"], ["Commands"], ["Rules"]],
    commands: ["Commands"],
    stack: ["Tech stack"],
  },
  skills: { purpose: ["Purpose"], skillNames: { index: "index" } },
});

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

const errorsOf = (diagnostics: readonly Diagnostic[]): readonly string[] =>
  pipe(
    diagnostics,
    Arr.filter(({ severity }) => severity === "error"),
    Arr.map(({ path, rule }) => `${path} ${rule}`),
  );

const PACKAGE = `{ "name": "@scope/demo", "files": ["dist"] }`;
const README =
  "# @scope/demo\n\nDemo does one thing.\n\n```sh\nnpm i @scope/demo\n```\n\nThe package ships agent skills for coding agents.\n";
const ROOT_AGENTS =
  "# demo\n\nDemo repository.\n\n## Tech stack\n\nTypeScript.\n\n## Commands\n\n```sh\nvp check\n```\n\n## Rules\n\n- Keep it short.\n";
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

test("each file kind gets its own rules", () =>
  Effect.gen(function* failing() {
    const diagnostics = yield* lintRepository(FAILING);

    expect(errorsOf(diagnostics)).toStrictEqual([
      "AGENTS.md markdownlint/MD041",
      "AGENTS.md agents-md/title",
      "AGENTS.md agents-md/sections",
      "AGENTS.md agents-md/skill-owned",
      "README.md readme/summary",
      "README.md readme/usage",
      "README.md readme/agent-skills",
      "README.md readme/title",
      "README.md readme/no-feature-list",
      "README.md readme/no-unshipped-links",
      "README.md docs/link-target-exists",
      "pkg/AGENTS.md agents-md/workspace-shape",
      "pkg/AGENTS.md agents-md/no-skill-names",
      "pkg/AGENTS.md agents-md/code-paths-exist",
      "pkg/AGENTS.md agents-md/english",
      "skills/demo/SKILL.md skill-md/title",
      "skills/demo/SKILL.md skill-md/purpose-first",
      "skills/demo/SKILL.md skill-md/description-person",
      "skills/demo/SKILL.md agnix/AS-004",
      "skills/demo/SKILL.md agnix/AS-017",
      "skills/demo/SKILL.md skill-md/no-when-section",
    ]);
  }).pipe(services.runPromise));

test("a skill links another skill through a skill: link", () =>
  Effect.gen(function* linked() {
    const diagnostics = yield* lintRepository({
      "package.json": PACKAGE,
      "README.md": README,
      "AGENTS.md": ROOT_AGENTS,
      "skills/demo/SKILL.md": `${SKILL}\n## 前提\n\n- <skill:demo#other-skill>\n`,
      "skills/other-skill/SKILL.md":
        "---\nname: other-skill\ndescription: Another skill.\n---\n\n# other-skill\n\n## Purpose\n\nAnother.\n",
      "dist/index.js": "",
    });

    expect(errorsOf(diagnostics)).toStrictEqual([]);
  }).pipe(services.runPromise));

test("skills and agent instructions carry no wording that expires", () =>
  Effect.gen(function* dated() {
    const diagnostics = yield* lintRepository({
      "package.json": PACKAGE,
      "README.md": `${README}\nReleased 2026-12-01.\n`,
      "AGENTS.md": `${ROOT_AGENTS}- Use tabs. (owner, 2026-12-01)\n`,
      "skills/demo/SKILL.md": `${SKILL}\nChecked (2026-11-28).\n`,
      "skills/demo/references/facts.md":
        "# Facts\n\n| Item | Value |\n| --- | --- |\n| Release | 2026-09-14 |\n",
      "skills/demo/usecases/run.md": "# Run\n\nRun `vp check` as written in `2026-01-01.log`.\n",
      "skills/demo/usecases/wait.md": "# Wait\n\nThis is slow as of now.\n",
      "docs/notes.md": "# Notes\n\nWritten 2026-12-01.\n",
      "dist/index.js": "",
    });
    const expiring = Str.includes("no-time-sensitive");

    expect(pipe(errorsOf(diagnostics), Arr.filter(expiring))).toStrictEqual([
      "AGENTS.md agents-md/no-time-sensitive",
      "skills/demo/SKILL.md skill-md/no-time-sensitive",
      "skills/demo/references/facts.md skill-md/no-time-sensitive",
      "skills/demo/usecases/wait.md skill-md/no-time-sensitive",
    ]);
  }).pipe(services.runPromise));

test("a config that extends one preset gets only the rules of that concern", () =>
  Effect.gen(function* single() {
    const diagnostics = yield* lintRepository(FAILING, { extends: [readme()] });

    expect(
      pipe(
        errorsOf(diagnostics),
        Arr.filter((line) => !Str.includes("markdownlint/")(line)),
      ),
    ).toStrictEqual([
      "README.md readme/summary",
      "README.md readme/usage",
      "README.md readme/agent-skills",
      "README.md readme/title",
      "README.md readme/no-feature-list",
      "README.md readme/no-unshipped-links",
    ]);
  }).pipe(services.runPromise));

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

const BODY =
  "Demo does one thing.\n\n```sh\nnpm i @scope/demo\n```\n\nThe package ships agent skills for coding agents.\n";
const HTML_LOGO = '<img src="logo.svg" alt="demo logo" width="256">';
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

const ONE_SENTENCE_LINE =
  "この文は日本語を 1 文 1 行で書くリポジトリの段落を表し、80 桁を大きく超えても折り返さずに 1 行のまま書き切ることを、プリセットが行の長さの規則で咎めないことを確かめるためにある。";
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

const LIST_FIRST = "skills/demo/SKILL.md skill-md/list-first";

const skillWith = (section: string): string =>
  `---\nname: demo\ndescription: Does a thing.\n---\n\n# demo\n\n## Purpose\n\nWhy.\n\n${section}\n`;

test.each([
  { section: "## Use cases\n\n- [a](usecases/a.md) when a happens", expected: [] },
  {
    section: "## References\n\n| File | When |\n| --- | --- |\n| [a](references/a.md) | a |",
    expected: [],
  },
  { section: "## Use cases\n\nRead one of these:\n\n- [a](usecases/a.md)", expected: [LIST_FIRST] },
  { section: "## References\n\nRead one of these.", expected: [LIST_FIRST] },
  { section: "## Rules\n\nWrite a sentence here.", expected: [] },
])("a list section starts with its list: $section", ({ section, expected }) =>
  Effect.gen(function* listFirst() {
    const diagnostics = yield* lintRepository({
      "skills/demo/SKILL.md": skillWith(section),
      "skills/demo/usecases/a.md": "# a\n",
      "skills/demo/references/a.md": "# a\n",
    });

    expect(
      pipe(
        errorsOf(diagnostics),
        Arr.filter((line) => line === LIST_FIRST),
      ),
    ).toStrictEqual(expected);
  }).pipe(services.runPromise),
);
