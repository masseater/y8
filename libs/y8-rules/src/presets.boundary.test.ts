import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, Order, String as Str, pipe } from "effect";

import { recommended } from "./index.ts";

type Finding = Effect.Success<ReturnType<typeof lintFiles>>[number];

const linesOf = (findings: readonly Finding[]): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ file, line, rule }) => `${file}:${String(line)} ${rule}`),
    Arr.sortBy(Str.Order),
  );

/** @hime5 y8-rules.test.presets.recommended */
const RECOMMENDED = recommended();

const lintRepository = (files: Readonly<Record<string, string>>): ReturnType<typeof lintFiles> =>
  lintFiles(y8(), { files, settings: RECOMMENDED });

/** @hime5 y8-rules.test.presets.package-manifest */
const PACKAGE = `{ "name": "@scope/demo", "files": ["dist", "skills"] }`;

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

const titleAndSummaryErrors = Effect.fn(function* titleAndSummaryErrors(text: string) {
  const findings = yield* lintRepository({ "package.json": PACKAGE, "README.md": text });
  return pipe(
    findings,
    Arr.filter(({ rule }) => rule === "readme/title" || rule === "readme/summary"),
    linesOf,
  );
});

const readmeErrors = Effect.fn(function* readmeErrors(text: string) {
  const findings = yield* lintRepository({
    "package.json": PACKAGE,
    "README.md": text,
    "dist/index.js": "",
  });
  return pipe(
    findings,
    Arr.filter(({ rule }) => rule === "readme/summary" || rule === "markdownlint/MD033"),
    linesOf,
  );
});

/** @hime5 y8-rules.test.presets.readme-body */
const BODY = "Demo does one thing.\n\n```sh\nnpm i @scope/demo\n```\n";

/** @hime5 y8-rules.test.presets.html-logo */
const HTML_LOGO = '<img src="logo.svg" alt="demo logo" width="256">';

/** @hime5 y8-rules.test.presets.markdown-logo */
const MARKDOWN_LOGO = "![demo logo](logo.svg)";

const paragraphsWith = Effect.fn(function* paragraphsWith(
  rule: string,
  paragraphs: readonly string[],
) {
  const lines = ["# Guide", "", ...Arr.intersperse(paragraphs, ""), ""];
  const findings = yield* lintRepository({ "guide.md": Arr.join(lines, "\n") });
  const reported = new Set(
    pipe(
      findings,
      Arr.filter((finding) => finding.rule === rule),
      Arr.map(({ line }) => line),
    ),
  );
  return pipe(
    lines,
    Arr.prepend(""),
    Arr.filter((_line, at) => reported.has(at)),
  );
});

/** @hime5 y8-rules.test.presets.japanese-long-line */
const ONE_SENTENCE_LINE =
  "この文は日本語を 1 文 1 行で書くリポジトリの段落を表し、80 桁を大きく超えても折り返さずに 1 行のまま書き切ることを、プリセットが行の長さの規則で咎めないことを確かめるためにある。";

/** @hime5 y8-rules.test.presets.english-long-line */
const ENGLISH_LINE =
  "Write each sentence on its own line and never wrap it at eighty columns, because a wrapped sentence splits across lines and every later edit reflows the whole paragraph into a noisy diff.";

/** @hime5 y8-rules.test.presets.by-rule */
const byRule = Order.mapInput(Str.Order, ({ rule }: { readonly rule: string }) => rule);

layer(nodeServices)("rules of the preset for each file", (it) => {
  it.effect("documents that follow the preset pass", () =>
    Effect.gen(function* passing() {
      const diagnostics = yield* lintRepository({
        "package.json": PACKAGE,
        "README.md": README,
        "AGENTS.md": ROOT_AGENTS,
        "skills/demo/SKILL.md": SKILL,
        "dist/index.js": "",
      });

      expect(linesOf(diagnostics)).toStrictEqual([]);
    }),
  );

  it.effect(
    "each file kind gets its own rules, and agent documents are left to agent-md-rules",
    () =>
      Effect.gen(function* failing() {
        const diagnostics = yield* lintRepository(FAILING);

        expect(linesOf(diagnostics)).toStrictEqual(
          pipe(
            [
              "AGENTS.md:1 markdownlint/MD041",
              "README.md:1 readme/summary",
              "README.md:1 readme/usage",
              "README.md:1 readme/agent-skills",
              "README.md:1 readme/title",
              "README.md:5 readme/no-feature-list",
              "README.md:7 readme/no-unshipped-links",
              "README.md:9 docs/link-target-exists",
            ],
            Arr.sortBy(Str.Order),
          ),
        );
      }),
  );
});

layer(nodeServices)("long lines", (it) => {
  it.effect("a long line is not reported, because documents keep one sentence per line", () =>
    Effect.gen(function* longLine() {
      const diagnostics = yield* lintRepository({
        "package.json": PACKAGE,
        "README.md": `${README}\n${ONE_SENTENCE_LINE}\n`,
        "AGENTS.md": `${ROOT_AGENTS}- ${ENGLISH_LINE}\n`,
        "dist/index.js": "",
      });

      expect(linesOf(diagnostics)).toStrictEqual([]);
    }),
  );
});

layer(nodeServices)("images above and in the opening of a README", (it) => {
  it.effect.each([
    HTML_LOGO,
    MARKDOWN_LOGO,
    `[${MARKDOWN_LOGO}](https://example.com) ${MARKDOWN_LOGO}`,
    `${MARKDOWN_LOGO} | ${MARKDOWN_LOGO}`,
    `${MARKDOWN_LOGO} &nbsp; ${MARKDOWN_LOGO}`,
    `${MARKDOWN_LOGO}\\\n${MARKDOWN_LOGO}`,
    "![**demo** `logo`](logo.svg)",
    `${HTML_LOGO} ${HTML_LOGO}`,
    `<a href="https://example.com">${HTML_LOGO}</a>`,
    `<p align="center">\n  ${HTML_LOGO}\n</p>`,
    `<div align="center">\n\n${MARKDOWN_LOGO}\n\n</div>`,
    `<picture>\n  <source srcset="dark.svg">\n  ${HTML_LOGO}\n</picture>`,
    `<a id="readme-top"></a>\n\n${MARKDOWN_LOGO}`,
  ])("images above the title leave the title and the summary in place: %s", (images) =>
    Effect.gen(function* imagesAboveTitle() {
      const errors = yield* titleAndSummaryErrors(`${images}\n\n# @scope/demo\n\n${BODY}`);

      expect(errors).toStrictEqual([]);
    }),
  );

  it.effect("a paragraph with an image and words is text, not an image", () =>
    Effect.gen(function* imageInText() {
      const underTitle = yield* titleAndSummaryErrors(
        `# @scope/demo\n\n${MARKDOWN_LOGO} Demo does one thing.\n`,
      );
      const aboveTitle = yield* titleAndSummaryErrors(
        `Some text ${MARKDOWN_LOGO} here.\n\n# @scope/demo\n\n${BODY}`,
      );
      const inHtml = yield* titleAndSummaryErrors(
        `<p>\n  ${HTML_LOGO} Some text.\n</p>\n\n# @scope/demo\n\n${BODY}`,
      );

      expect(underTitle).toStrictEqual([]);
      expect(aboveTitle).toStrictEqual(["README.md:1 readme/title"]);
      expect(inHtml).toStrictEqual(["README.md:1 readme/title"]);
    }),
  );
});

layer(nodeServices)("a logo under the title of a README", (it) => {
  it.effect.each([
    { logo: HTML_LOGO, expected: [] },
    { logo: "> Read this first.", expected: [] },
    { logo: MARKDOWN_LOGO, expected: [] },
    {
      logo: `<div align="center">\n\n${MARKDOWN_LOGO}\n\n</div>`,
      expected: ["README.md:3 markdownlint/MD033"],
    },
    { logo: `${HTML_LOGO}\n\n## Usage`, expected: ["README.md:1 readme/summary"] },
    { logo: `${MARKDOWN_LOGO}\n\n## Usage`, expected: ["README.md:1 readme/summary"] },
    {
      logo: `<a id="logo"></a>\n\n${MARKDOWN_LOGO}\n\n## Usage`,
      expected: ["README.md:1 readme/summary", "README.md:3 markdownlint/MD033"],
    },
  ])(
    "what stands between the title and the summary is not taken for the summary: $logo",
    ({ logo, expected }) =>
      Effect.gen(function* logoUnderTitle() {
        const errors = yield* readmeErrors(`# @scope/demo\n\n${logo}\n\n${BODY}`);

        expect(errors).toStrictEqual(expected);
      }),
  );
});

layer(nodeServices)("title and summary of a README", (it) => {
  it.effect.each(["<!-- Written by hand -->", "<!-- Written by hand -->\n\n<!-- Read on npm -->"])(
    "a comment above the title leaves the title and the summary in place: %s",
    (comment) =>
      Effect.gen(function* commentAboveTitle() {
        const diagnostics = yield* lintRepository({
          "package.json": PACKAGE,
          "README.md": `${comment}\n\n${README}`,
          "dist/index.js": "",
        });

        expect(linesOf(diagnostics)).toStrictEqual([]);
      }),
  );

  it.effect.each([
    {
      summary: "ファイルを読む。変わった行を探す。結果を書き出す。",
      expected: ["README.md:1 readme/summary"],
    },
    { summary: "読めた？直した！終わり。", expected: ["README.md:1 readme/summary"] },
    { summary: "ファイルを読む。変わった行を探す。", expected: [] },
    { summary: "「終わった。」と「次へ。」を出す。（もう一度出せる。）", expected: [] },
    { summary: "本当に速い！？はい。", expected: [] },
  ])("a Japanese summary holds at most two sentences: $summary", ({ summary, expected }) =>
    Effect.gen(function* japaneseSummary() {
      const errors = yield* readmeErrors(`# @scope/demo\n\n${summary}\n`);

      expect(errors).toStrictEqual(expected);
    }),
  );
});

layer(nodeServices)("placeholders", (it) => {
  it.effect("coming soon is a placeholder in any letter case, outside code", () =>
    Effect.gen(function* comingSoon() {
      const placeholders = [
        "TODO: write this.",
        "FIXME",
        "The size is TBD.",
        "WIP",
        "Coming soon.",
        "Coming Soon",
        "coming soon",
        "The guide is COMING SOON.",
      ];
      const others = ["It is coming, but not soon.", "Write `Coming soon` there.", "The Todo app."];
      const reported = yield* paragraphsWith("docs/no-placeholder", [...placeholders, ...others]);

      expect(reported).toStrictEqual(placeholders);
    }),
  );

  it.effect.each(["y8-disable", "y8-disable-file", "y8-disable-next-line"])(
    "a placeholder is reported below a comment of %s",
    (comment) =>
      Effect.gen(function* commented() {
        const reported = yield* paragraphsWith("docs/no-placeholder", [
          `<!-- ${comment} docs/no-placeholder -->`,
          "Coming soon.",
        ]);

        expect(reported).toStrictEqual(["Coming soon."]);
      }),
  );
});

layer(nodeServices)("home paths", (it) => {
  it.effect("a path in a home directory is reported wherever it starts, but not in a URL", () =>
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
        "/home/alice",
        "/home/ or a/b",
        "https://example.com/?from=/home/alice/x",
        "https://example.com/a:/home/alice/x,/Users/alice/x",
        "src/home/alice/x",
      ];
      const reported = yield* paragraphsWith("docs/no-local-path", [...local, ...others]);

      expect(reported).toStrictEqual(local);
    }),
  );
});

layer(nodeServices)("email addresses", (it) => {
  it.effect("a line that names thousands of people is read for email addresses", () =>
    Effect.gen(function* thanks() {
      const people = pipe(
        Arr.range(FIRST_PERSON, LAST_PERSON),
        Arr.map((person) => `@person${String(person)}`),
        Arr.join(" "),
      );
      const diagnostics = yield* lintRepository({
        "package.json": PACKAGE,
        "thanks.md": `# Thanks\n\nThanks to ${people} and <one@example.org>.\n`,
      });

      expect(
        pipe(
          diagnostics,
          Arr.map(({ rule, message }) => `${rule} ${message}`),
        ),
      ).toStrictEqual([
        "docs/no-email Email address one@example.org; refer to the person another way",
      ]);
    }),
  );
});

layer(nodeServices)("repeated headings", (it) => {
  it.effect("a heading may repeat under another heading, but not beside itself", () =>
    Effect.gen(function* repeated() {
      const findings = yield* lintRepository({
        "guide.md": "# Guide\n\n## A\n\n### Use\n\n## B\n\n### Use\n\n### Use\n",
      });

      expect(linesOf(findings)).toStrictEqual(["guide.md:11 markdownlint/MD024"]);
    }),
  );
});

layer(nodeServices)("links and HTML", (it) => {
  it.effect("inline HTML other than images is still reported", () =>
    Effect.gen(function* otherHtml() {
      const errors = yield* readmeErrors(
        `# @scope/demo\n\n${BODY}\n<details><summary>More</summary>Text.</details>\n`,
      );

      expect(errors).toStrictEqual([
        "README.md:9 markdownlint/MD033",
        "README.md:9 markdownlint/MD033",
      ]);
    }),
  );

  it.effect("a github: or npm: link must be written in a form that can be looked up", () =>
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
    }),
  );
});

layer(nodeServices)("fixes of the preset", (it) => {
  it.effect("Rust and TypeScript rules give the fix in the text of the file", () =>
    Effect.gen(function* fixes() {
      const before = "# 😀\r\n\r\n";
      const written = String.raw`[a](docs\b.md)`;
      const text = `${before}${written}  c\t\r\n`;
      const findings = yield* lintFiles(y8(), {
        files: { "a.md": `\uFEFF${text}` },
        settings: {
          extends: [recommended()],
          rules: { "docs/link-target-exists": "off" },
        },
      });
      const link = before.length;
      const target = link + "[a](".length;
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
          fix: { start: target, end: target + String.raw`docs\b.md`.length, text: "docs/b.md" },
        },
        { rule: "markdownlint/MD009", fix: { start: tab, end: tab + "\t".length, text: "" } },
        { rule: "markdownlint/MD010", fix: { start: tab, end: tab + "\t".length, text: "" } },
      ]);
    }),
  );
});
