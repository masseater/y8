import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { lintFiles, testRepository } from "@r_masseater/vpa-lintframe/testing";
import { checkTool } from "@r_masseater/vpa/run";
import { Array as Arr, Effect, FileSystem, Option, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { definePlugin, defineRule, linksOf, localTargetOf, proseNodes, y8 } from "./index.ts";
import type { Linted } from "./lint.test.fixture.ts";

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

/** @hime5 y8.test.lint.todo-rule */
const noTodo = defineRule({
  meta: { description: "Leaves no TODO" },
  create: (context) => ({
    text: (node): void => {
      for (const at of Option.toArray(Str.indexOf("TODO")(context.textOf(node)))) {
        context.report({
          node,
          message: "TODO is left",
          column: context.positionOf(node.start).column + at,
        });
      }
    },
  }),
});

/** @hime5 y8.test.lint.link-at-top-rule */
const linkAtTop = defineRule({
  meta: { description: "Reports each link at the first line" },
  create: (context) => ({
    link: (node): void => {
      context.report({ node, line: 1, message: "A link" });
    },
  }),
});

/** @hime5 y8.test.lint.title-rule */
const frontmatterTitle = defineRule({
  meta: { description: "Reads the title of the frontmatter" },
  create: (context) => ({
    document: (): void => {
      const title = pipe(
        Option.fromNullishOr(context.frontmatter),
        Option.map((front) => front["title"]),
      );
      context.report({ line: 1, message: `title ${String(Option.getOrUndefined(title))}` });
    },
  }),
});

/** @hime5 y8.test.lint.manifest-rule */
const guideManifest = defineRule({
  meta: { description: "Names the package of the guide", readsOtherFiles: true },
  create: (context) => ({
    document: (): void => {
      const { directory } = context.manifestOf("libs/b/docs/guide.md") ?? { directory: "nothing" };
      context.report({ line: 1, message: directory });
    },
  }),
});

/** @hime5 y8.test.lint.link-rule */
const linkTarget = defineRule({
  meta: { description: "Links point to files", readsOtherFiles: true },
  create: (context) => ({
    link: (node): void => {
      for (const target of Option.toArray(localTargetOf(context)(node))) {
        context.report({ node, message: `${target} ${String(context.exists(target))}` });
      }
    },
  }),
});

/** @hime5 y8.test.lint.nodes-rule */
const countNodes = defineRule({
  meta: { description: "Counts the links and the texts" },
  create: (context) => ({
    document: (): void => {
      const links = String(linksOf(context).length);
      const texts = String(proseNodes(context).length);
      context.report({ line: 1, message: `${links} links and ${texts} texts` });
    },
  }),
});

/** @hime5 y8.test.lint.local */
const local = definePlugin({
  rules: {
    "no-todo": noTodo,
    "frontmatter-title": frontmatterTitle,
    "guide-manifest": guideManifest,
    "link-target": linkTarget,
    nodes: countNodes,
  },
});

const messagesOf = (
  files: Readonly<Record<string, string | Uint8Array>>,
  rule: string,
  argumentsOf: readonly string[] = [],
): Linted<readonly string[]> =>
  lintFiles(y8(), {
    files,
    settings: { plugins: { local }, rules: { [rule]: "error" } },
    selected: argumentsOf,
  }).pipe(Effect.map(Arr.map(({ file, message }) => `${file} ${message}`)));

const checkLines = (
  files: Readonly<Record<string, string | Uint8Array>>,
  settings: Y8Settings,
  argumentsOf: readonly string[] = [],
): Linted<readonly string[]> =>
  lintFiles(y8(), { files, settings, selected: argumentsOf }).pipe(
    Effect.map((findings) =>
      pipe(
        findings,
        Arr.map(
          ({ file, line, column, rule }) => `${file}:${String(line)}:${String(column)} ${rule}`,
        ),
      ),
    ),
  );

/** @hime5 y8.test.lint.reading-rule */
const readsPath = defineRule({
  meta: { description: "Tells the text of the files it links", readsOtherFiles: true },
  create: (context) => ({
    link: (node): void => {
      for (const target of Option.toArray(localTargetOf(context)(node))) {
        context.report({ node, message: context.readText(target) ?? "no text" });
      }
    },
  }),
});

/** @hime5 y8.test.lint.reading-settings */
const READING: Y8Settings = {
  plugins: { local: definePlugin({ rules: { reads: readsPath } }) },
  rules: { "local/reads": "error" },
};

/** @hime5 y8.test.lint.longer-than-a-name */
const LONGER_THAN_A_NAME = 300;

/** @hime5 y8.test.lint.long-name */
const LONG_NAME = Str.repeat(LONGER_THAN_A_NAME)("a");

const guideExists = (
  meta: Parameters<typeof defineRule>[0]["meta"],
): ReturnType<typeof defineRule> =>
  defineRule({
    meta,
    create: (context) => ({
      document: (): void => {
        if (!context.exists("docs/guide.md")) {
          context.report({ line: 1, message: "The guide is missing" });
        }
      },
    }),
  });

const lintGuide = (meta: Parameters<typeof guideExists>[0]): ReturnType<typeof checkLines> =>
  checkLines(
    { "a.md": "# A\n" },
    {
      plugins: { guide: definePlugin({ rules: { exists: guideExists(meta) } }) },
      rules: { "guide/exists": "error" },
    },
  );

/** @hime5 y8.test.lint.finishing-rule */
const finishTodo = defineRule({
  meta: { description: "Turns a TODO into a DONE" },
  create: (context) => ({
    text: (node): void => {
      if (Str.startsWith("TODO")(context.textOf(node))) {
        const end = node.start + "TODO".length;
        context.report({
          node,
          message: "TODO is left",
          fix: { start: node.start, end, text: "DONE\n" },
        });
      }
    },
  }),
});

/** @hime5 y8.test.lint.inserts */
const INSERTS = [
  { at: 0, placed: 0 },
  { at: 1, placed: 0 },
  { at: 3, placed: 1 },
  { at: 4, placed: 1 },
  { at: 1000, placed: 3 },
];

type RuleContext = Parameters<Parameters<typeof defineRule>[0]["create"]>[0];

/** @hime5 y8.test.lint.reads */
const READS: readonly {
  readonly entry: string;
  readonly read: (context: RuleContext) => unknown;
}[] = [
  { entry: "exists", read: ({ exists }) => exists("b.md") },
  { entry: "filesUnder", read: ({ filesUnder }) => filesUnder("docs") },
  { entry: "manifest", read: ({ manifest }) => manifest },
  { entry: "manifestOf", read: ({ manifestOf }) => manifestOf("b.md") },
  { entry: "readText", read: ({ readText }) => readText("b.md") },
];

/** @hime5 y8.test.lint.deep */
const DEEP = 20_000;

layer(nodeServices)((it) => {
  it.effect("a TypeScript rule visits the tree and reports UTF-16 columns", () =>
    Effect.gen(function* columns() {
      const found = yield* checkLines(
        { "a.md": "# A\n\n😀 TODO now\n" },
        { plugins: { local }, rules: { "local/no-todo": "error" } },
      );

      expect(found).toStrictEqual(["a.md:3:4 local/no-todo"]);
    }),
  );

  it.effect("a rule that is not turned on reports nothing", () =>
    Effect.gen(function* off() {
      const found = yield* checkLines(
        { "a.md": "# A\n\nTODO\n" },
        {
          plugins: { local },
          rules: { "local/no-todo": "error", "local/frontmatter-title": "off" },
        },
      );

      expect(found).toStrictEqual(["a.md:3:1 local/no-todo"]);
    }),
  );

  it.effect("a run with 0 rules fails", () =>
    Effect.gen(function* noRules() {
      const { root } = yield* testRepository(y8(), {
        "vite.config.ts": "export default { y8: {} };\n",
        "a.md": "# A\n",
      });
      const failure = yield* checkTool(y8(), root).pipe(Effect.flip);

      expect(failure.message).toContain("有効なルールが 0 個");
    }),
  );

  it.effect("rules read the parsed YAML frontmatter", () =>
    Effect.gen(function* frontmatter() {
      const found = yield* checkLines(
        { "a.md": "---\ntitle: Hello\n---\n\n# A\n" },
        { plugins: { local }, rules: { "local/frontmatter-title": "error" } },
      );

      expect(found).toStrictEqual(["a.md:1:undefined local/frontmatter-title"]);
    }),
  );
});

layer(nodeServices)((it) => {
  it.effect.each([
    { form: "a file that ends at the fence", text: "---\ntitle: Hello\n---", title: "Hello" },
    { form: "CRLF after a BOM", text: "\uFEFF---\r\ntitle: Hello\r\n---\r\n", title: "Hello" },
    { form: "a wide space after a fence", text: "---\u3000\ntitle: Hello\n---\n", title: "Hello" },
    { form: "an indented fence", text: "---\ntitle: |-\n  ---\n---\n", title: "---" },
    { form: "TOML", text: "+++\ntitle = 'Hello'\n+++\n", title: "undefined" },
    { form: "JSON", text: '{\n"title": "Hello"\n}\n', title: "undefined" },
    { form: "a later line", text: "# A\n\n---\ntitle: Hello\n---\n", title: "undefined" },
  ])("the frontmatter in $form gives $title", ({ text, title }) =>
    Effect.gen(function* frontmatterForm() {
      const messages = yield* messagesOf({ "a.md": text }, "local/frontmatter-title");

      expect(messages).toStrictEqual([`a.md title ${title}`]);
    }),
  );

  it.effect("a rule finds the package.json of a file that the run does not lint", () =>
    Effect.gen(function* narrowed() {
      const messages = yield* messagesOf(
        {
          "package.json": `{ "name": "root" }`,
          "libs/b/package.json": `{ "name": "b" }`,
          "libs/b/docs/guide.md": "# Guide\n",
          "a.md": "# A\n",
        },
        "local/guide-manifest",
        ["a.md"],
      );

      expect(messages).toStrictEqual(["a.md libs/b"]);
    }),
  );

  it.effect("a link reaches a file whose name holds the characters that a URL reserves", () =>
    Effect.gen(function* reserved() {
      const messages = yield* messagesOf(
        { "docs/a#b?.md": "# B\n", "docs/index.md": "[t](a%23b%3F.md#top)\n" },
        "local/link-target",
      );

      expect(messages).toStrictEqual(["docs/index.md docs/a#b?.md true"]);
    }),
  );
});

layer(nodeServices)((it) => {
  it.effect("overrides change the rules only for the files they match", () =>
    Effect.gen(function* overrides() {
      const found = yield* checkLines(
        { "a.md": "# A\n\nTODO\n", "docs/b.md": "# B\n\nTODO\n" },
        {
          plugins: { local },
          rules: { "local/no-todo": "error" },
          overrides: [{ files: ["docs/**"], rules: { "local/no-todo": "off" } }],
        },
      );

      expect(found).toStrictEqual(["a.md:3:1 local/no-todo"]);
    }),
  );

  it.effect("a file that is not UTF-8 is reported instead of stopping the run", () =>
    Effect.gen(function* notUtf8() {
      const findings = yield* lintFiles(y8(), {
        files: { "bad.md": Buffer.from("# \u00FF\n", "latin1"), "ok.md": "# A\n\nTODO\n" },
        settings: { plugins: { local }, rules: { "local/no-todo": "error" } },
      });

      expect(
        pipe(
          findings,
          Arr.map(({ file, rule }) => `${file} ${rule}`),
        ),
      ).toStrictEqual(["bad.md y8/utf8", "ok.md local/no-todo"]);
    }),
  );
});

layer(nodeServices)((it) => {
  it.effect.each([
    { target: "a file", path: "b.txt", text: "Hello" },
    { target: "a path that does not exist", path: "gone.txt", text: "no text" },
    { target: "a directory", path: "docs", text: "no text" },
    { target: "a path below a file", path: "b.txt/c.txt", text: "no text" },
    { target: "a file that is not UTF-8", path: "latin1.txt", text: "no text" },
    { target: "a name that no file can have", path: "a%00b.txt", text: "no text" },
    { target: "a name that is too long", path: LONG_NAME, text: "no text" },
  ])("readText of $target gives '$text'", ({ path, text }) =>
    Effect.gen(function* reading() {
      const findings = yield* lintFiles(y8(), {
        files: {
          "a.md": `[t](${path})\n`,
          "b.txt": "Hello",
          "docs/c.txt": "C",
          "latin1.txt": Buffer.from("\u00FF", "latin1"),
        },
        settings: READING,
      });

      expect(
        pipe(
          findings,
          Arr.map(({ message }) => message),
        ),
      ).toStrictEqual([text]);
    }),
  );

  it.effect("readText of a file that cannot be read fails the run by its path", () =>
    Effect.gen(function* unreadable() {
      const fileSystem = yield* FileSystem.FileSystem;
      const { root, lint } = yield* testRepository(y8(), { "a.md": "[t](loop.txt)\n" });
      yield* fileSystem.symlink("loop.txt", `${root}/loop.txt`);
      const failure = yield* lint(READING).pipe(Effect.flip);

      expect(failure.message).toContain("loop.txt: ");
    }),
  );
});

layer(nodeServices)((it) => {
  it.effect("extends layers its rules below the ones the config writes", () =>
    Effect.gen(function* extended() {
      const found = yield* checkLines(
        { "a.md": "# A\n\nTODO\n" },
        {
          extends: [{ plugins: { local }, rules: { "local/no-todo": "error" } }],
          rules: { "local/no-todo": "off", "local/frontmatter-title": "error" },
        },
      );

      expect(found).toStrictEqual(["a.md:1:undefined local/frontmatter-title"]);
    }),
  );

  it.effect.each(READS)("$entry counts as a read of another file", ({ read }) =>
    Effect.gen(function* undeclaredReads() {
      const reads = defineRule({
        meta: { description: "Reads another file" },
        create: (context) => ({
          document: (): void => {
            read(context);
          },
        }),
      });
      const failure = yield* lintFiles(y8(), {
        files: { "a.md": "# A\n" },
        settings: {
          plugins: { local: definePlugin({ rules: { reads, "reads-too": reads } }) },
          rules: { "local/reads": "error", "local/reads-too": "error" },
        },
      }).pipe(Effect.flip);

      expect(failure.message).toContain("local/reads, local/reads-too");
    }),
  );

  it.effect("a rule that reads other files without saying so fails the run by its name", () =>
    Effect.gen(function* undeclared() {
      const failure = yield* lintGuide({ description: "The guide exists" }).pipe(Effect.flip);
      const declared = yield* lintGuide({ description: "The guide exists", readsOtherFiles: true });

      expect(failure.message).toContain("guide/exists");
      expect(declared).toStrictEqual(["a.md:1:undefined guide/exists"]);
    }),
  );
});

layer(nodeServices)((it) => {
  it.effect.each([
    {
      name: "after an emoji, in a file that starts with a byte order mark",
      mark: "\uFEFF",
      before: "# 😀\r\n\r\n",
      lineBreak: "\r\n",
    },
    {
      name: "after a byte order mark inside the text",
      mark: "",
      before: "# A\uFEFFB\n\n",
      lineBreak: "\n",
    },
    { name: "in a file whose lines end with CR", mark: "", before: "# A\r\r", lineBreak: "\r" },
  ])("a fix fits the file as it is written: $name", ({ mark, before, lineBreak }) =>
    Effect.gen(function* fixes() {
      const findings = yield* lintFiles(y8(), {
        files: { "a.md": `${mark}${before}TODO now${lineBreak}` },
        settings: {
          plugins: { local: definePlugin({ rules: { "finish-todo": finishTodo } }) },
          rules: { "local/finish-todo": "error" },
        },
      });

      expect(
        pipe(
          findings,
          Arr.map(({ fix }) => fix),
        ),
      ).toStrictEqual([
        { start: before.length, end: before.length + "TODO".length, text: `DONE${lineBreak}` },
      ]);
    }),
  );
});

layer(nodeServices)((it) => {
  it.effect("every fix of a file is placed, also inside a character and past the end", () =>
    Effect.gen(function* placedFixes() {
      const inserts = defineRule({
        meta: { description: "Inserts at fixed offsets" },
        create: (context) => ({
          document: (): void => {
            for (const { at } of INSERTS) {
              context.report({ message: "Insert", fix: { start: at, end: at, text: "" } });
            }
          },
        }),
      });
      const findings = yield* lintFiles(y8(), {
        files: { "a.md": "日本\n" },
        settings: {
          plugins: { local: definePlugin({ rules: { inserts } }) },
          rules: { "local/inserts": "error" },
        },
      });

      expect(
        pipe(
          findings,
          Arr.map(({ fix }) => fix),
        ),
      ).toStrictEqual(
        pipe(
          INSERTS,
          Arr.map(({ placed: at }) => ({ start: at, end: at, text: "" })),
        ),
      );
    }),
  );
});

layer(nodeServices)((it) => {
  it.effect("a document nested deeper than the call stack is linted", () =>
    Effect.gen(function* deep() {
      const findings = yield* lintFiles(y8(), {
        files: { "a.md": `${Str.repeat(DEEP)(">")} TODO [a](b.md)\n` },
        settings: {
          plugins: { local },
          rules: { "local/nodes": "error", "local/no-todo": "error" },
        },
      });

      expect(
        pipe(
          findings,
          Arr.map(({ message }) => message),
          Arr.sortBy(Str.Order),
        ),
      ).toStrictEqual(["1 links and 2 texts", "TODO is left"]);
    }),
  );
});

layer(nodeServices)("the place of a finding", (it) => {
  it.effect("a line given with a node is the place, without the column of the node", () =>
    Effect.gen(function* givenLine() {
      const found = yield* checkLines(
        { "a.md": "# A\n\nSee [b](b.md)\n" },
        {
          plugins: { top: definePlugin({ rules: { links: linkAtTop } }) },
          rules: { "top/links": "error" },
        },
      );

      expect(found).toStrictEqual(["a.md:1:undefined top/links"]);
    }),
  );
});
