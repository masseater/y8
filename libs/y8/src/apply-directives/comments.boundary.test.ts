import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { Array as Arr, Effect, ManagedRuntime, Record as Rec, String as Str, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { definePlugin, defineRule } from "#/index.ts";
import { lintFiles } from "#/testing.ts";

/** @hime5 y8.test.comments.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 y8.test.comments.start */
const START = 0;

const startsOf =
  (word: string) =>
  (text: string): readonly number[] =>
    pipe(
      text,
      Str.matchAll(new RegExp(word, "gu")),
      Arr.fromIterable,
      Arr.map(({ index = START }) => index),
    );

const wordRule = (word: string): ReturnType<typeof defineRule> =>
  defineRule({
    meta: { description: `Leaves no ${word}` },
    create: (context) => ({
      text: (node): void => {
        const { line, column } = context.positionOf(node.start);
        for (const start of startsOf(word)(context.textOf(node))) {
          context.report({ line, column: column + start, message: word });
        }
      },
    }),
  });

/** @hime5 y8.test.comments.whole-line-rule */
const wholeLine = defineRule({
  meta: { description: "Reports the first line without a column" },
  create: (context) => ({
    document: (): void => {
      context.report({ line: 1, message: "line" });
    },
  }),
});

/** @hime5 y8.test.comments.local */
const local = definePlugin({
  rules: { todo: wordRule("TODO"), fixme: wordRule("FIXME"), "whole-line": wholeLine },
});

const shownOf = ({
  line,
  column,
  rule,
}: Effect.Success<ReturnType<typeof lintFiles>>[number]): string =>
  `${String(line)}:${String(column)} ${rule}`;

const turnedOn = (rules: readonly string[]): Readonly<Record<string, "error">> =>
  Rec.fromEntries(
    pipe(
      rules,
      Arr.map((rule) => [`local/${rule}`, "error"] as const),
    ),
  );

const foundIn = (
  lines: readonly string[],
  rules: readonly string[],
): Effect.Effect<
  readonly string[],
  Effect.Error<ReturnType<typeof lintFiles>>,
  Effect.Services<ReturnType<typeof lintFiles>>
> =>
  lintFiles(
    { "a.md": Arr.join(lines, "\n") },
    { plugins: { local }, rules: turnedOn(rules), reportUnusedDirectives: true },
  ).pipe(Effect.map(Arr.map(shownOf)));

test.each([
  {
    name: "a blank line may stand between a next-line comment and its line",
    lines: ["<!-- y8-disable-next-line local/todo -->", "", "TODO", "", "TODO"],
    found: ["5:1 local/todo"],
  },
  {
    name: "a line that holds only the marks of a quote is blank",
    lines: ["> <!-- y8-disable-next-line local/todo -->", ">", "> TODO", ">", "> TODO"],
    found: ["5:3 local/todo"],
  },
  {
    name: "a next-line comment covers its line and no text beside itself",
    lines: ["a <!-- y8-disable-next-line local/todo --> TODO", "TODO", "TODO"],
    found: ["1:44 local/todo", "3:1 local/todo"],
  },
  {
    name: "an enable comment that names a rule ends a disable comment without a name",
    lines: ["<!-- y8-disable -->", "", "TODO", "", "<!-- y8-enable local/todo -->", "", "TODO"],
    found: ["7:1 local/todo"],
  },
  {
    name: "a next-line comment on the last line stops nothing",
    lines: ["TODO", "", "<!-- y8-disable-next-line local/todo -->"],
    found: ["1:1 local/todo", "3:1 y8/unused-directive"],
  },
  {
    name: "a comment in a code block of a list is code",
    lines: ["- a", "", "  ```md", "  <!-- y8-disable local/todo -->", "  ```", "", "TODO"],
    found: ["7:1 local/todo"],
  },
  {
    name: "a comment in a code block of a quote is code",
    lines: ["> ```md", "> <!-- y8-disable local/todo -->", "> ```", "", "TODO"],
    found: ["5:1 local/todo"],
  },
  {
    name: "a comment in an indented code block is code",
    lines: ["    <!-- y8-disable local/todo -->", "", "TODO"],
    found: ["3:1 local/todo"],
  },
  {
    name: "a comment in a code span over two lines is code",
    lines: ["`a", "b <!-- y8-disable local/todo -->`", "", "TODO"],
    found: ["4:1 local/todo"],
  },
  {
    name: "a comment in a comment is no comment of its own",
    lines: ["<!--", "<!-- y8-disable local/todo -->", "", "TODO"],
    found: ["4:1 local/todo"],
  },
  {
    name: "a comment among other HTML is read",
    lines: ["<div>", "<!-- y8-disable local/todo -->", "</div>", "", "TODO"],
    found: [],
  },
])("$name", ({ lines, found }) =>
  Effect.gen(function* comments() {
    const places = yield* foundIn(lines, ["todo"]);

    expect(places).toStrictEqual(found);
  }).pipe(services.runPromise),
);

test("next-line comments one below the other cover the same line", () =>
  Effect.gen(function* stacked() {
    const found = yield* foundIn(
      [
        "<!-- y8-disable-next-line local/todo -->",
        "<!-- y8-disable-next-line local/fixme -->",
        "TODO FIXME",
      ],
      ["todo", "fixme"],
    );

    expect(found).toStrictEqual([]);
  }).pipe(services.runPromise));

test("a finding without a column is about its whole line", () =>
  Effect.gen(function* wholeLines() {
    const stopped = yield* foundIn(["<!-- y8-disable local/whole-line -->"], ["whole-line"]);
    const before = yield* foundIn(["", "<!-- y8-disable local/whole-line -->"], ["whole-line"]);

    expect(stopped).toStrictEqual([]);
    expect(before).toStrictEqual(["1:undefined local/whole-line", "2:1 y8/unused-directive"]);
  }).pipe(services.runPromise));

test("a comment in the frontmatter stops the findings of the lines below it", () =>
  Effect.gen(function* frontmatter() {
    const found = yield* foundIn(
      ["---", "# <!-- y8-disable local/todo -->", "a: 1", "---", "", "TODO"],
      ["todo"],
    );

    expect(found).toStrictEqual([]);
  }).pipe(services.runPromise));
