import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { readme } from "./index.ts";

const linesIn = Effect.fn(function* linesIn(text: string) {
  const findings = yield* lintFiles(y8(), {
    settings: readme(),
    files: { "package.json": `{ "name": "@scope/demo" }`, "README.md": text },
  });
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

layer(nodeServices)("sections of a README", (it) => {
  it.effect.each([
    { rule: "api-section", reported: "API Reference", passing: "Optional" },
    { rule: "no-toc", reported: "Table of contents", passing: "Contents of a deck" },
    { rule: "no-requirements", reported: "Requirements", passing: "Required files" },
    { rule: "no-migration", reported: "Migrating from 1.0", passing: "Immigration forms" },
  ])("readme/$rule reports $reported and passes $passing", ({ rule, reported, passing }) =>
    Effect.gen(function* headings() {
      const found = yield* linesIn(
        `${OPENING}\n## ${passing}\n\nText.\n\n## ${reported}\n\nText.\n`,
      );

      expect(found).toStrictEqual([`README.md:13 readme/${rule}`]);
    }),
  );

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
