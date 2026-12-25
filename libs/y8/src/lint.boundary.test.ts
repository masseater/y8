import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, ManagedRuntime, Option, String as Str, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { definePlugin, defineRule, linksOf, localTargetOf, proseNodes } from "./index.ts";
import type { y8 } from "./index.ts";
import { lintFiles } from "./testing.ts";

type ToolError = Effect.Error<typeof installAll>;

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

type Needs = Effect.Services<ReturnType<typeof lintFiles>>;

/** @hime5 y8.test.lint.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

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
): Effect.Effect<readonly string[], ToolError, Needs> =>
  lintFiles(files, { plugins: { local }, rules: { [rule]: "error" } }, argumentsOf).pipe(
    Effect.map(Arr.map(({ file, message }) => `${file} ${message}`)),
  );

const checkLines = (
  files: Readonly<Record<string, string | Uint8Array>>,
  settings: Y8Settings,
  argumentsOf: readonly string[] = [],
): Effect.Effect<readonly string[], ToolError, Needs> =>
  lintFiles(files, settings, argumentsOf).pipe(
    Effect.map((findings) =>
      pipe(
        findings,
        Arr.map(
          ({ file, line, column, rule }) => `${file}:${String(line)}:${String(column)} ${rule}`,
        ),
      ),
    ),
  );

test("a TypeScript rule visits the tree and reports UTF-16 columns", () =>
  Effect.gen(function* columns() {
    const found = yield* checkLines(
      { "a.md": "# A\n\n😀 TODO now\n" },
      { plugins: { local }, rules: { "local/no-todo": "error" } },
    );

    expect(found).toStrictEqual(["a.md:3:4 local/no-todo"]);
  }).pipe(services.runPromise));

test("a rule that is not turned on reports nothing, and 0 rules fail the run", () =>
  Effect.gen(function* off() {
    const found = yield* checkLines(
      { "a.md": "# A\n\nTODO\n" },
      { plugins: { local }, rules: { "local/no-todo": "error", "local/frontmatter-title": "off" } },
    );

    expect(found).toStrictEqual(["a.md:3:1 local/no-todo"]);
  }).pipe(services.runPromise));

test("rules read the parsed YAML frontmatter", () =>
  Effect.gen(function* frontmatter() {
    const found = yield* checkLines(
      { "a.md": "---\ntitle: Hello\n---\n\n# A\n" },
      { plugins: { local }, rules: { "local/frontmatter-title": "error" } },
    );

    expect(found).toStrictEqual(["a.md:1:undefined local/frontmatter-title"]);
  }).pipe(services.runPromise));

test.each([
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
  }).pipe(services.runPromise),
);

test("a rule finds the package.json of a file that the run does not lint", () =>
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
  }).pipe(services.runPromise));

test("a link reaches a file whose name holds the characters that a URL reserves", () =>
  Effect.gen(function* reserved() {
    const messages = yield* messagesOf(
      { "docs/a#b?.md": "# B\n", "docs/index.md": "[t](a%23b%3F.md#top)\n" },
      "local/link-target",
    );

    expect(messages).toStrictEqual(["docs/index.md docs/a#b?.md true"]);
  }).pipe(services.runPromise));

test("overrides change the rules only for the files they match", () =>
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
  }).pipe(services.runPromise));

test("a file that is not UTF-8 is reported instead of stopping the run", () =>
  Effect.gen(function* notUtf8() {
    const findings = yield* lintFiles(
      { "bad.md": Buffer.from("# \u00FF\n", "latin1"), "ok.md": "# A\n\nTODO\n" },
      { plugins: { local }, rules: { "local/no-todo": "error" } },
    );

    expect(
      pipe(
        findings,
        Arr.map(({ file, rule }) => `${file} ${rule}`),
      ),
    ).toStrictEqual(["ok.md local/no-todo", "bad.md y8/utf8"]);
  }).pipe(services.runPromise));

test("a y8 comment stops the rule only between its two comments", () =>
  Effect.gen(function* range() {
    const text =
      "# T\n\nx <!-- y8-disable local/no-todo --> TODO <!-- y8-enable local/no-todo --> TODO\n";
    const found = yield* checkLines(
      { "a.md": text },
      { plugins: { local }, rules: { "local/no-todo": "error" } },
    );

    expect(found).toStrictEqual([expect.stringMatching(/^a\.md:3:\d+ local\/no-todo$/u)]);
  }).pipe(services.runPromise));

test("reportUnusedDirectives reports a y8 comment that stops nothing", () =>
  Effect.gen(function* unused() {
    const text = "# T\n\n<!-- y8-disable-next-line local/no-todo -->\nshort\n";
    const quiet = yield* checkLines(
      { "a.md": text },
      { plugins: { local }, rules: { "local/no-todo": "error" } },
    );
    const reported = yield* checkLines(
      { "a.md": text },
      { plugins: { local }, rules: { "local/no-todo": "error" }, reportUnusedDirectives: true },
    );

    expect(quiet).toStrictEqual([]);
    expect(reported).toStrictEqual(["a.md:3:1 y8/unused-directive"]);
  }).pipe(services.runPromise));

test("inlineConfig false ignores the comments", () =>
  Effect.gen(function* inline() {
    const found = yield* checkLines(
      { "a.md": "# T\n\n<!-- y8-disable-next-line local/no-todo -->\nTODO\n" },
      { plugins: { local }, rules: { "local/no-todo": "error" }, inlineConfig: false },
    );

    expect(found).toStrictEqual(["a.md:4:1 local/no-todo"]);
  }).pipe(services.runPromise));

test("extends layers its rules below the ones the config writes", () =>
  Effect.gen(function* extended() {
    const found = yield* checkLines(
      { "a.md": "# A\n\nTODO\n" },
      {
        extends: [{ plugins: { local }, rules: { "local/no-todo": "error" } }],
        rules: { "local/no-todo": "off", "local/frontmatter-title": "error" },
      },
    );

    expect(found).toStrictEqual(["a.md:1:undefined local/frontmatter-title"]);
  }).pipe(services.runPromise));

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

test("a rule that reads other files without saying so fails the run by its name", () =>
  Effect.gen(function* undeclared() {
    const failure = yield* lintGuide({ description: "The guide exists" }).pipe(Effect.flip);
    const declared = yield* lintGuide({ description: "The guide exists", readsOtherFiles: true });

    expect(failure.message).toContain("guide/exists");
    expect(declared).toStrictEqual(["a.md:1:undefined guide/exists"]);
  }).pipe(services.runPromise));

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

test.each([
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
    const findings = yield* lintFiles(
      { "a.md": `${mark}${before}TODO now${lineBreak}` },
      {
        plugins: { local: definePlugin({ rules: { "finish-todo": finishTodo } }) },
        rules: { "local/finish-todo": "error" },
      },
    );

    expect(
      pipe(
        findings,
        Arr.map(({ fix }) => fix),
      ),
    ).toStrictEqual([
      { range: [before.length, before.length + "TODO".length], text: `DONE${lineBreak}` },
    ]);
  }).pipe(services.runPromise),
);

/** @hime5 y8.test.lint.deep */
const DEEP = 20_000;

test("a document nested deeper than the call stack is linted", () =>
  Effect.gen(function* deep() {
    const findings = yield* lintFiles(
      { "a.md": `${Str.repeat(DEEP)(">")} TODO [a](b.md)\n` },
      { plugins: { local }, rules: { "local/nodes": "error", "local/no-todo": "error" } },
    );

    expect(
      pipe(
        findings,
        Arr.map(({ message }) => message),
        Arr.sortBy(Str.Order),
      ),
    ).toStrictEqual(["1 links and 2 texts", "TODO is left"]);
  }).pipe(services.runPromise));
