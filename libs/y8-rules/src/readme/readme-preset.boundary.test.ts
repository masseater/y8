import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, ManagedRuntime, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { readme } from "./index.ts";

/** @hime5 y8-rules.test.readme-rules.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

type Settings = ReturnType<typeof y8>["settings"]["Type"];

type Lines = Effect.Effect<
  readonly string[],
  Effect.Error<ReturnType<typeof lintFiles>>,
  Effect.Services<ReturnType<typeof lintFiles>>
>;

const linesIn = (text: string, settings: Settings = readme()): Lines =>
  lintFiles(y8(), {
    settings,
    files: {
      "package.json": `{ "name": "@scope/demo" }`,
      "README.md": text,
    },
  }).pipe(Effect.map(Arr.map(({ file, line, rule }) => `${file}:${String(line)} ${rule}`)));

/** @hime5 y8-rules.test.readme-rules.opening */
const OPENING = "# @scope/demo\n\nDemo does one thing.\n\n```sh\ndemo\n```\n";

test.each([
  { rule: "api-section", reported: "API Reference", passing: "Optional" },
  { rule: "no-toc", reported: "Table of contents", passing: "Contents of a deck" },
  { rule: "no-requirements", reported: "Requirements", passing: "Required files" },
  { rule: "no-migration", reported: "Migrating from 1.0", passing: "Immigration forms" },
])("readme/$rule reports $reported and passes $passing", ({ rule, reported, passing }) =>
  Effect.gen(function* headings() {
    const found = yield* linesIn(`${OPENING}\n## ${passing}\n\nText.\n\n## ${reported}\n\nText.\n`);

    expect(found).toStrictEqual([`README.md:13 readme/${rule}`]);
  }).pipe(services.runPromise),
);

/** @hime5 y8-rules.test.readme-rules.opening-lines */
const OPENING_LINES = 7;

const readmeOf = (lines: number): string =>
  `${OPENING}${pipe(
    Arr.makeBy(lines - OPENING_LINES, () => "Text."),
    Arr.join("\n"),
  )}\n`;

const withMax = (options: { readonly max: number }): Settings => ({
  extends: [readme()],
  overrides: [{ files: ["**/README.md"], rules: { "readme/length": ["error", options] } }],
});

/** @hime5 y8-rules.test.readme-rules.shorter */
const SHORTER = withMax({ max: 20 });

/** @hime5 y8-rules.test.readme-rules.longer */
const LONGER = withMax({ max: 151 });

test.each([
  { lines: 150, settings: readme(), expected: [] },
  { lines: 151, settings: readme(), expected: ["README.md:151 readme/length"] },
  { lines: 20, settings: SHORTER, expected: [] },
  { lines: 21, settings: SHORTER, expected: ["README.md:21 readme/length"] },
  { lines: 151, settings: LONGER, expected: [] },
])("readme/length reads $lines lines against its limit", ({ lines, settings, expected }) =>
  Effect.gen(function* length() {
    const found = yield* linesIn(readmeOf(lines), settings);

    expect(found).toStrictEqual(expected);
  }).pipe(services.runPromise),
);

/** @hime5 y8-rules.test.readme-rules.inline-project-docs */
const INLINE_PROJECT_DOCS = ["README.md:9 readme/no-inline-project-docs"];

test.each([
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
  }).pipe(services.runPromise),
);

test.each([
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
    }).pipe(services.runPromise),
);
