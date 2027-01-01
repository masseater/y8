import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { expect } from "vite-plus/test";

import {
  afterTitle,
  codeTextOf,
  definePlugin,
  defineRule,
  descendants,
  directoryOf,
  headingsOf,
  isPublished,
  joinPath,
  matchesAny,
  normalized,
  ownPackage,
  plainText,
  sectionLevel,
  sectionNamed,
  sectionsOf,
  sentenceCount,
  skillNameFromPath,
  skillNamesIn,
  subHeadingsOf,
  tag,
  titleOf,
  y8,
} from "./index.ts";
import type { Linted } from "./lint.test.fixture.ts";

type RuleContext = Parameters<Parameters<typeof defineRule>[0]["create"]>[0];

const readIn = <Value>(
  files: Readonly<Record<string, string>>,
  read: (context: RuleContext) => Value,
  file = "a.md",
): Linted<readonly Value[]> =>
  Effect.gen(function* readRule() {
    const values: Value[] = [];
    const rule = defineRule({
      meta: { description: "Keeps what it reads", readsOtherFiles: true },
      create: (context) => ({
        document: (): void => {
          values.push(read(context));
        },
      }),
    });
    yield* lintFiles(y8(), {
      files,
      settings: {
        plugins: { local: definePlugin({ rules: { read: rule } }) },
        rules: { "local/read": "error" },
      },
      selected: [file],
    });
    return values;
  });

const readEach = <Given, Value>(
  given: readonly Given[],
  read: (item: Given) => Value,
): Linted<readonly Value[]> =>
  readIn({ "a.md": "# A\n" }, () => pipe(given, Arr.map(read))).pipe(Effect.map(Arr.flatten));

const orNone = Option.getOrElse(() => "none");

/** @hime5 y8.test.markdown.sections */
const SECTIONS = `![badge](b.svg)

<!-- comment -->

# Title

Lead

## A

a

### A1

a1

## B

# Other

> ## Quoted
`;

layer(nodeServices)((it) => {
  it.effect.each([
    {
      holds: "a soft break",
      text: "One is here.\nTwo is here.",
      plain: "One is here. Two is here.",
    },
    { holds: "a hard break", text: "hard  \nbreak", plain: "hard break" },
    { holds: "an entity", text: "A &amp; B &#35;", plain: "A & B #" },
    { holds: "escaped backticks at its edges", text: "\\`a\\`", plain: "`a`" },
    { holds: "a code span", text: "Use `x` *now*", plain: "Use x now" },
    { holds: "a code span with two backticks", text: "`` `a` ``", plain: "`a`" },
    { holds: "a code span over two lines", text: "`a\nb`", plain: "a b" },
    { holds: "an entity in a code span", text: "`&amp;`", plain: "&amp;" },
    { holds: "a link and an image", text: "[a](b.md) ![c](d.png)", plain: "a c" },
  ])("plainText of a text with $holds", ({ text, plain }) =>
    Effect.gen(function* plainOf() {
      const texts = yield* readIn({ "a.md": `${text}\n` }, (context) =>
        plainText(context)(context.root),
      );

      expect(texts).toStrictEqual([plain]);
    }),
  );

  it.effect("codeTextOf gives the code of a code span and the source of a code block", () =>
    Effect.gen(function* codes() {
      const texts = yield* readIn({ "a.md": "`` `a` `` `b`\n\n```sh\nc\n```\n" }, (context) =>
        pipe(
          descendants(context.root),
          Arr.filter(({ type }) => type === tag().code || type === tag().codeBlock),
          Arr.map(codeTextOf(context)),
        ),
      );

      expect(texts).toStrictEqual([["`a`", "b", "```sh\nc\n```"]]);
    }),
  );
});

layer(nodeServices)((it) => {
  it.effect(
    "the headings are told apart by level, and a section ends at the next heading that is not below it",
    () =>
      Effect.gen(function* outline() {
        const told = yield* readIn({ "a.md": SECTIONS }, (context) => ({
          headings: pipe(
            headingsOf(context),
            Arr.map(({ level, text }) => `${String(level)} ${text}`),
          ),
          subHeadings: pipe(
            subHeadingsOf(context),
            Arr.map(({ text }) => text),
          ),
          atSectionLevel: pipe(
            headingsOf(context),
            Arr.filter(({ level }) => level === sectionLevel()),
            Arr.map(({ text }) => text),
          ),
          sections: pipe(
            sectionsOf(context),
            Arr.map(({ heading, blocks }) => ({
              heading: heading.text,
              blocks: pipe(blocks, Arr.map(plainText(context))),
            })),
          ),
        }));

        expect(told).toStrictEqual([
          {
            headings: ["1 Title", "2 A", "3 A1", "2 B", "1 Other", "2 Quoted"],
            subHeadings: ["A", "A1", "B", "Quoted"],
            atSectionLevel: ["A", "B", "Quoted"],
            sections: [
              { heading: "Title", blocks: ["Lead", "A", "a", "A1", "a1", "B"] },
              { heading: "A", blocks: ["a", "A1", "a1"] },
              { heading: "A1", blocks: ["a1"] },
              { heading: "B", blocks: [] },
              { heading: "Other", blocks: ["Quoted"] },
            ],
          },
        ]);
      }),
  );
});

layer(nodeServices)((it) => {
  it.effect.each([
    { form: "badges and comments above the title", text: SECTIONS, title: "Title", after: "Lead" },
    { form: "no title", text: "## A\n\nText\n", title: "none", after: "Text" },
    { form: "nothing after the title", text: "# A\n", title: "A", after: "none" },
    { form: "no text", text: "", title: "none", after: "none" },
  ])("titleOf and afterTitle read a file with $form", ({ text, title, after }) =>
    Effect.gen(function* titled() {
      const told = yield* readIn({ "a.md": text }, (context) => ({
        title: pipe(
          titleOf(context),
          Option.map((heading) => heading.text),
          orNone,
        ),
        after: pipe(afterTitle(context), Option.map(plainText(context)), orNone),
      }));

      expect(told).toStrictEqual([{ title, after }]);
    }),
  );

  it.effect("skillNamesIn names each skill of the repository once", () =>
    Effect.gen(function* skills() {
      const names = yield* readIn(
        {
          "a.md": "# A\n",
          "libs/a/skills/one/SKILL.md": "# One\n",
          "libs/b/skills/one/SKILL.md": "# One\n",
          "skills/two/SKILL.md": "# Two\n",
          "skills/two/references/SKILL.md": "# Part\n",
        },
        skillNamesIn,
      );

      expect(names).toStrictEqual([["one", "two"]]);
    }),
  );
});

layer(nodeServices)((it) => {
  it.effect("skillNameFromPath names the directory between skills and SKILL.md", () =>
    Effect.gen(function* skillNames() {
      const told = yield* readEach(
        [
          "skills/a/SKILL.md",
          "libs/x/skills/b/SKILL.md",
          "skills//SKILL.md",
          "skills/a/b/SKILL.md",
          "skills/SKILL.md",
          "skills/a/README.md",
          "other/a/SKILL.md",
        ],
        (path) => orNone(skillNameFromPath(path)),
      );

      expect(told).toStrictEqual(["a", "b", "none", "none", "none", "none", "none"]);
    }),
  );

  it.effect.each([
    { text: "", count: 1 },
    { text: "No end", count: 1 },
    { text: "One. Two! Three?", count: 3 },
    { text: "Wait... Go.", count: 2 },
    { text: "Version 1.2.3 is out.", count: 1 },
    { text: "一つ。二つ！三つ？", count: 3 },
    { text: "「一つ。」と言う。", count: 1 },
    { text: "本当！？はい。", count: 2 },
  ])("'$text' has $count sentences", ({ text, count }) =>
    Effect.gen(function* sentences() {
      const counts = yield* readEach([text], sentenceCount);

      expect(counts).toStrictEqual([count]);
    }),
  );

  it.effect("normalized resolves the dots of a path and gives nothing above the root", () =>
    Effect.gen(function* resolved() {
      const told = yield* readEach(["a/./b//c", "a/b/../c", "a/..", "../a", "a/../../a"], (path) =>
        orNone(normalized(path)),
      );

      expect(told).toStrictEqual(["a/b/c", "a/c", "", "none", "none"]);
    }),
  );
});

layer(nodeServices)((it) => {
  it.effect("directoryOf gives the path above a file, and nothing for a file of the root", () =>
    Effect.gen(function* directories() {
      const told = yield* readEach(["a/b/c.md", "c.md"], directoryOf);

      expect(told).toStrictEqual(["a/b", ""]);
    }),
  );

  it.effect("joinPath leaves out the empty parts", () =>
    Effect.gen(function* joined() {
      const told = yield* readEach(
        [
          ["a", "b.md"],
          ["", "a", "", "b.md"],
        ],
        (parts) => joinPath(...parts),
      );

      expect(told).toStrictEqual(["a/b.md", "a/b.md"]);
    }),
  );

  it.effect("matchesAny compares whole names and ignores the case", () =>
    Effect.gen(function* matching() {
      const told = yield* readEach(
        ["install", "SETUP", "Install it", ""],
        matchesAny(["Install", "Setup"]),
      );

      expect(told).toStrictEqual([true, true, false, false]);
    }),
  );
});

layer(nodeServices)((it) => {
  it.effect("isPublished wants a name and no private", () =>
    Effect.gen(function* published() {
      const told = yield* readEach(
        [
          { name: "a" },
          { name: "a", private: false },
          { name: "a", private: true },
          {},
          { name: true },
        ],
        isPublished,
      );

      expect(told).toStrictEqual([true, true, false, false, false]);
    }),
  );
});

layer(nodeServices)((it) => {
  it.effect.each([
    { given: "the first of two sections", names: ["B", "A"], blocks: ["a", "A1", "a1"] },
    { given: "a name in another case", names: ["b"], blocks: [] },
    { given: "the name of a title", names: ["Title"], blocks: "none" },
    { given: "the name of a part of a section", names: ["A1"], blocks: "none" },
    { given: "the name of a quoted section", names: ["Quoted"], blocks: "none" },
  ])("sectionNamed by $given", ({ names, blocks }) =>
    Effect.gen(function* named() {
      const found = yield* readIn({ "a.md": SECTIONS }, (context) =>
        pipe(
          sectionNamed(names)(context),
          Option.map((section) => pipe(section.blocks, Arr.map(plainText(context)))),
          orNone,
        ),
      );

      expect(found).toStrictEqual([blocks]);
    }),
  );

  it.effect.each([
    { holds: "a package.json", file: "package.json", found: { directory: "", data: {} } },
    { holds: "a package.json without an object", file: "package.json", text: "[]", found: "none" },
    { holds: "no package.json", file: "b/package.json", found: "none" },
  ])("ownPackage beside $holds", ({ file, text = "{}", found }) =>
    Effect.gen(function* own() {
      const told = yield* readIn({ "a.md": "# A\n", [file]: text }, (context) =>
        pipe(ownPackage(context), orNone),
      );

      expect(told).toStrictEqual([found]);
    }),
  );

  it.effect("ownPackage is not the package of a directory above", () =>
    Effect.gen(function* above() {
      const told = yield* readIn(
        { "a/b.md": "# B\n", "package.json": "{}" },
        (context) => Option.isSome(ownPackage(context)),
        "a/b.md",
      );

      expect(told).toStrictEqual([false]);
    }),
  );
});
