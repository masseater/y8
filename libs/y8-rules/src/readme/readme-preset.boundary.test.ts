import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { readme } from "./index.ts";

const findingsIn = (text: string): ReturnType<typeof lintFiles> =>
  lintFiles(y8(), {
    settings: readme(),
    files: { "package.json": `{ "name": "@scope/demo" }`, "README.md": text },
  });

const linesIn = Effect.fn(function* linesIn(text: string) {
  const findings = yield* findingsIn(text);
  return pipe(
    findings,
    Arr.map(({ file, line, rule }) => `${file}:${String(line)} ${rule}`),
    Arr.sortBy(Str.Order),
  );
});

/** @hime5 y8-rules.test.readme-rules.opening */
const OPENING = "# @scope/demo\n\nDemo does one thing.\n\n```sh\ndemo\n```\n";

/** @hime5 y8-rules.test.readme-rules.opening-lines */
const OPENING_LINES = 7;

const readmeOf = (lines: number): string =>
  `${OPENING}${pipe(
    Arr.makeBy(lines - OPENING_LINES, () => "Text."),
    Arr.join("\n"),
  )}\n`;

/** @hime5 y8-rules.test.readme-rules.inline-project-docs */
const INLINE_PROJECT_DOCS = ["README.md:9 readme/no-inline-project-docs"];

/** @hime5 y8-rules.test.readme-rules.banned */
const BANNED = [
  {
    rule: "api-section",
    message: "README repeats the API; link the types or the docs instead",
    reported: [
      "API",
      "API Reference",
      "Options",
      "Configuration",
      "Parameters",
      "Props",
      "Reference",
      "オプション",
      "設定項目",
      "リファレンス",
    ],
    passing: ["Optional", "API keys", "Load options", "設定項目を読む"],
  },
  {
    rule: "no-toc",
    message: "GitHub and npm already show an outline of the headings",
    reported: ["Table of contents", "Contents", "TOC", "目次"],
    passing: ["Contents of a deck", "Table contents"],
  },
  {
    rule: "no-feature-list",
    message: "the summary under the title already says what the package is for",
    reported: [
      "Features",
      "Key features",
      "Why",
      "Why demo?",
      "Motivation",
      "Benefits",
      "特徴",
      "機能一覧",
      "主な機能",
      "なぜ作ったか",
      "動機",
    ],
    passing: ["Features of a file", "Hidden features", "Whyever", "Ask why"],
  },
  {
    rule: "no-requirements",
    message: "engines and peerDependencies in package.json hold this",
    reported: [
      "Requirements",
      "Prerequisites",
      "Compatibility",
      "動作環境",
      "必要条件",
      "前提条件",
      "要件",
    ],
    passing: ["Required files", "Requirements file", "Check requirements"],
  },
  {
    rule: "no-migration",
    message: "migration is left to the release notes",
    reported: [
      "Migration",
      "Migrating from 1.0",
      "Upgrade",
      "Upgrading",
      "Breaking changes",
      "移行",
      "移行の手順",
      "アップグレード方法",
    ],
    passing: ["Immigration forms", "Breaking changes into steps", "Run an upgrade"],
  },
] as const;

/** @hime5 y8-rules.test.readme-rules.project-docs */
const PROJECT_DOCS: readonly string[] = [
  "Changelog",
  "Change log",
  "Security",
  "Code of Conduct",
  "Contributing",
  "Contribute",
  "貢献",
  "変更履歴",
  "セキュリティ",
  "行動規範",
  "コントリビューション",
];

layer(nodeServices)("sections of a README", (it) => {
  it.effect.each(BANNED)(
    "readme/$rule reports whole headings only",
    ({ rule, message, reported, passing }) =>
      Effect.gen(function* headings() {
        const sections = pipe(
          [...passing, ...reported],
          Arr.map((heading) => `\n## ${heading}\n\nText.\n`),
          Arr.join(""),
        );
        const findings = yield* findingsIn(`${OPENING}${sections}`);

        expect(
          pipe(
            findings,
            Arr.map((found) => `${found.rule} ${found.message}`),
          ),
        ).toStrictEqual(
          pipe(
            reported,
            Arr.map((heading) => `readme/${rule} ${heading}: ${message}`),
          ),
        );
      }),
  );
});

layer(nodeServices)("the length of a project document in a README", (it) => {
  it.effect.each([
    { name: "one link", section: "## Security\n\nSee [a](a.txt).\n", expected: [] },
    {
      name: "two links",
      section: "## Security\n\nSee [a](a.txt) and [b](b.txt).\n",
      expected: INLINE_PROJECT_DOCS,
    },
    {
      name: "two blocks",
      section: "## Contributing\n\nOpen an issue.\n\nSend a patch.\n",
      expected: INLINE_PROJECT_DOCS,
    },
    {
      name: "no block",
      section: "## Security\n",
      expected: [],
    },
    {
      name: "one block without a link",
      section: "## Security\n\nWrite to the owner.\n",
      expected: [],
    },
    {
      name: "two blocks under another heading",
      section: "## Secure use\n\nSet a key.\n\nRotate it.\n",
      expected: [],
    },
  ])("readme/no-inline-project-docs reads a section with $name", ({ section, expected }) =>
    Effect.gen(function* projectDocs() {
      const found = yield* linesIn(`${OPENING}\n${section}`);

      expect(found).toStrictEqual(expected);
    }),
  );
});

layer(nodeServices)("project documents in a README", (it) => {
  it.effect("readme/no-inline-project-docs knows the headings of project documents", () =>
    Effect.gen(function* projectHeadings() {
      const sections = pipe(
        PROJECT_DOCS,
        Arr.map((heading) => `\n## ${heading}\n\nOne.\n\nTwo.\n`),
        Arr.join(""),
      );
      const findings = yield* findingsIn(`${OPENING}${sections}`);

      expect(
        pipe(
          findings,
          Arr.map(({ message }) => message),
        ),
      ).toStrictEqual(
        pipe(
          PROJECT_DOCS,
          Arr.map((heading) => `${heading}: link to the file instead of writing it here`),
        ),
      );
    }),
  );
});

layer(nodeServices)("length and usage of a README", (it) => {
  it.effect.each([
    { lines: 150, expected: [] },
    { lines: 151, expected: ["README.md:151 readme/length"] },
  ])("readme/length reads $lines lines against its limit", ({ lines, expected }) =>
    Effect.gen(function* length() {
      const found = yield* linesIn(readmeOf(lines));

      expect(found).toStrictEqual(expected);
    }),
  );

  it.effect.each([
    { link: "[a](https://example.com/docker)", expected: ["README.md:1 readme/usage"] },
    { link: "[the doctor command](https://example.com)", expected: ["README.md:1 readme/usage"] },
    {
      link: "![documentation](https://example.com/guide.png)",
      expected: ["README.md:1 readme/usage"],
    },
    { link: "[a](https://demo.readthedocs.io)", expected: [] },
    { link: "[a](https://apidocs.example.com)", expected: [] },
    { link: "[a](https://example.com/demo_guide.html)", expected: [] },
    { link: "[Documentation](https://example.com)", expected: [] },
    { link: "[docsを読む](https://example.com)", expected: [] },
    { link: "[公式ドキュメント](https://example.com)", expected: [] },
  ])(
    "readme/usage looks for a link to the documentation by whole words: $link",
    ({ link, expected }) =>
      Effect.gen(function* docsLink() {
        const found = yield* linesIn(`# @scope/demo\n\nDemo does one thing.\n\n${link}\n`);

        expect(found).toStrictEqual(expected);
      }),
  );
});
