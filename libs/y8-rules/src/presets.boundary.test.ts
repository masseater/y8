import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { mergeOutcomes, installAll } from "@r_masseater/vpa";
import type { y8 } from "@r_masseater/y8";
import { lintFiles } from "@r_masseater/y8/testing";
import { Array as Arr, Effect, ManagedRuntime, Option, Order, String as Str, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { documents, recommended } from "./index.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

type Needs = Effect.Services<ReturnType<typeof lintFiles>>;

/** @hime5 y8-rules.test.presets.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 y8-rules.test.presets.recommended */
const RECOMMENDED: Y8Settings = recommended();

const lintRepository = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<readonly Finding[], ToolError, Needs> => lintFiles(files, RECOMMENDED);

const errorsOf = (diagnostics: readonly Finding[]): readonly string[] =>
  pipe(
    diagnostics,
    Arr.map(({ file, rule }) => `${file} ${rule}`),
    Arr.sortBy(Str.Order),
  );

/** @hime5 y8-rules.test.presets.package-manifest */
const PACKAGE = `{ "name": "@scope/demo", "files": ["dist"] }`;

/** @hime5 y8-rules.test.presets.readme */
const README =
  '# @scope/demo\n\nDemo does one thing.\n\n```sh\nnpm i @scope/demo\n```\n\nTo load its agent skills, add `permissions: { "@scope/demo": { skills: true } }` to `pnpm-workspace.yaml`.\n';

/** @hime5 y8-rules.test.presets.root-agents */
const ROOT_AGENTS =
  "# demo\n\nDemo repository.\n\n## Tech stack\n\nTypeScript.\n\n## Commands\n\n```sh\nvp check\n```\n\n## Rules\n\n- Keep it short.\n";

/** @hime5 y8-rules.test.presets.first-person */
const FIRST_PERSON = 1;

/** @hime5 y8-rules.test.presets.last-person */
const LAST_PERSON = 20_000;

/** @hime5 y8-rules.test.presets.skill */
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

/** @hime5 y8-rules.test.presets.failing-tree */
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

    expect(errorsOf(diagnostics)).toStrictEqual(
      pipe(
        [
          "AGENTS.md markdownlint/MD041",
          "README.md readme/summary",
          "README.md readme/usage",
          "README.md readme/agent-skills",
          "README.md readme/title",
          "README.md readme/no-feature-list",
          "README.md readme/no-unshipped-links",
          "README.md docs/link-target-exists",
        ],
        Arr.sortBy(Str.Order),
      ),
    );
  }).pipe(services.runPromise));

const readmeErrors = (text: string): Effect.Effect<readonly string[], ToolError, Needs> =>
  lintRepository({ "package.json": PACKAGE, "README.md": text, "dist/index.js": "" }).pipe(
    Effect.map((diagnostics) =>
      pipe(
        errorsOf(diagnostics),
        Arr.filter((line) => line === "README.md readme/summary" || Str.includes("MD033")(line)),
      ),
    ),
  );

/** @hime5 y8-rules.test.presets.readme-body */
const BODY = "Demo does one thing.\n\n```sh\nnpm i @scope/demo\n```\n";

/** @hime5 y8-rules.test.presets.html-logo */
const HTML_LOGO = '<img src="logo.svg" alt="demo logo" width="256">';

/** @hime5 y8-rules.test.presets.markdown-logo */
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

test.each(["<!-- Written by hand -->", "<!-- Written by hand -->\n\n<!-- Read on npm -->"])(
  "a comment above the title leaves the title and the summary in place: %s",
  (comment) =>
    Effect.gen(function* commentAboveTitle() {
      const diagnostics = yield* lintRepository({
        "package.json": PACKAGE,
        "README.md": `${comment}\n\n${README}`,
        "dist/index.js": "",
      });

      expect(errorsOf(diagnostics)).toStrictEqual([]);
    }).pipe(services.runPromise),
);

test.each([
  {
    summary: "ファイルを読む。変わった行を探す。結果を書き出す。",
    expected: ["README.md readme/summary"],
  },
  { summary: "読めた？直した！終わり。", expected: ["README.md readme/summary"] },
  { summary: "ファイルを読む。変わった行を探す。", expected: [] },
  { summary: "「終わった。」と「次へ。」を出す。（もう一度出せる。）", expected: [] },
  { summary: "本当に速い！？はい。", expected: [] },
])("a Japanese summary holds at most two sentences: $summary", ({ summary, expected }) =>
  Effect.gen(function* japaneseSummary() {
    const errors = yield* readmeErrors(`# @scope/demo\n\n${summary}\n`);

    expect(errors).toStrictEqual(expected);
  }).pipe(services.runPromise),
);

const paragraphsWith = (
  rule: string,
  paragraphs: readonly string[],
): Effect.Effect<readonly string[], ToolError, Needs> => {
  const lines = ["# Guide", "", ...Arr.intersperse(paragraphs, ""), ""];
  return lintRepository({ "guide.md": Arr.join(lines, "\n") }).pipe(
    Effect.map((diagnostics) => {
      const reported = new Set(
        pipe(
          diagnostics,
          Arr.filter((diagnostic) => diagnostic.rule === rule),
          Arr.map(({ line }) => line),
        ),
      );
      return pipe(
        lines,
        Arr.prepend(""),
        Arr.filter((_line, at) => reported.has(at)),
      );
    }),
  );
};

test("coming soon is a placeholder in any letter case, outside code", () =>
  Effect.gen(function* comingSoon() {
    const placeholders = [
      "Coming soon.",
      "Coming Soon",
      "coming soon",
      "The guide is COMING SOON.",
    ];
    const others = ["It is coming, but not soon.", "Write `Coming soon` there.", "The Todo app."];
    const reported = yield* paragraphsWith("docs/no-placeholder", [...placeholders, ...others]);

    expect(reported).toStrictEqual(placeholders);
  }).pipe(services.runPromise));

test.each(["y8-disable", "y8-disable-file", "y8-disable-next-line"])(
  "a placeholder is reported below a comment of %s",
  (comment) =>
    Effect.gen(function* commented() {
      const reported = yield* paragraphsWith("docs/no-placeholder", [
        `<!-- ${comment} docs/no-placeholder -->`,
        "Coming soon.",
      ]);

      expect(reported).toStrictEqual(["Coming soon."]);
    }).pipe(services.runPromise),
);

test("a path in a home directory is reported wherever it starts, but not in a URL", () =>
  Effect.gen(function* localPaths() {
    const local = [
      "/home/alice/bin",
      "X=/home/alice/bin",
      "--dir=/Users/alice/x",
      "PATH:/home/alice/bin",
      "/usr/bin,/home/alice/bin",
      "date >/home/alice/log",
      String.raw`DIR=C:\Users\alice`,
      "file:///home/alice/work",
      "FILE:///home/alice/work",
      "file:///C:/Users/alice/work",
      "[site](https://example.com),/home/alice/work",
      "https://example.com HOME=/home/alice/work",
    ];
    const others = [
      "https://example.com/home/alice/x",
      "https://example.com/?from=/home/alice/x",
      "https://example.com/a:/home/alice/x,/Users/alice/x",
      "src/home/alice/x",
    ];
    const reported = yield* paragraphsWith("docs/no-local-path", [...local, ...others]);

    expect(reported).toStrictEqual(local);
  }).pipe(services.runPromise));

test("a line that names thousands of people is read for email addresses", () =>
  Effect.gen(function* thanks() {
    const people = pipe(
      Arr.range(FIRST_PERSON, LAST_PERSON),
      Arr.map((person) => `@person${String(person)}`),
      Arr.join(" "),
    );
    const diagnostics = yield* lintRepository({
      "package.json": PACKAGE,
      "thanks.md": `# Thanks\n\nThanks to ${people} and one@example.org.\n`,
    });

    expect(
      pipe(
        diagnostics,
        Arr.map(({ rule, message }) => `${rule} ${message}`),
      ),
    ).toStrictEqual([
      "docs/no-email Email address one@example.org; refer to the person another way",
    ]);
  }).pipe(services.runPromise));

test("inline HTML other than images is still reported", () =>
  Effect.gen(function* otherHtml() {
    const errors = yield* readmeErrors(
      `# @scope/demo\n\n${BODY}\n<details><summary>More</summary>Text.</details>\n`,
    );

    expect(errors).toStrictEqual(["README.md markdownlint/MD033", "README.md markdownlint/MD033"]);
  }).pipe(services.runPromise));

/** @hime5 y8-rules.test.presets.japanese-long-line */
const ONE_SENTENCE_LINE =
  "この文は日本語を 1 文 1 行で書くリポジトリの段落を表し、80 桁を大きく超えても折り返さずに 1 行のまま書き切ることを、プリセットが行の長さの規則で咎めないことを確かめるためにある。";

/** @hime5 y8-rules.test.presets.english-long-line */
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
        Arr.map(({ file, line }) => `${file}:${String(line)}`),
      ),
    ).toStrictEqual(["docs/pointers.md:5", "docs/pointers.md:7"]);
  }).pipe(services.runPromise));

/** @hime5 y8-rules.test.presets.by-rule */
const byRule = Order.mapInput(Str.Order, ({ rule }: { readonly rule: string }) => rule);

test("Rust and TypeScript rules give the fix in the text of the file", () =>
  Effect.gen(function* fixes() {
    const before = "# 😀\r\n\r\n";
    const written = String.raw`[a](docs\b.md)`;
    const text = `${before}${written}  c\t\r\n`;
    const findings = yield* lintFiles(
      { "a.md": `\uFEFF${text}` },
      {
        extends: [recommended()],
        rules: { "docs/link-target-exists": "off" },
      },
    );
    const link = before.length;
    const tab = link + `${written}  c`.length;

    expect(
      pipe(
        findings,
        Arr.map(({ rule, fix }) => ({ rule, fix })),
        Arr.sortBy(byRule),
      ),
    ).toStrictEqual([
      {
        rule: "docs/link-forward-slash",
        fix: { range: [link, link + written.length], text: "[a](docs/b.md)" },
      },
      { rule: "markdownlint/MD009", fix: { range: [tab, tab + "\t".length], text: "" } },
      { rule: "markdownlint/MD010", fix: { range: [tab, tab + "\t".length], text: "" } },
    ]);
  }).pipe(services.runPromise));

test.each([
  {
    name: "code in the text of the link",
    written: "[see `](a\\b.md)` x](a\\b.md)",
    fixed: "[see `](a\\b.md)` x](a/b.md)",
  },
  {
    name: "a title with the same letters",
    written: String.raw`![é](a\b.md "](a\b.md")`,
    fixed: String.raw`![é](a/b.md "](a\b.md")`,
  },
  { name: "no text", written: String.raw`![](a\b.md)`, fixed: "![](a/b.md)" },
])("the forward slash fix changes only the destination: $name", ({ written, fixed }) =>
  Effect.gen(function* onlyDestination() {
    const findings = yield* lintFiles(
      { "a.md": `# A\n\n${written}\n` },
      { extends: [documents()], rules: { "docs/link-target-exists": "off" } },
    );

    expect(
      pipe(
        findings,
        Arr.flatMap(({ fix }) => Option.toArray(Option.fromNullishOr(fix))),
        Arr.map(({ text }) => text),
      ),
    ).toStrictEqual([fixed]);
  }).pipe(services.runPromise),
);
