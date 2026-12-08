import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { Array as Arr, Effect, ManagedRuntime, Option, String as Str, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import type { MarkdownNode, RuleContext, Visitors } from "./index.ts";
import { lintFiles } from "./lint.test.support.ts";
import { definePlugin, defineRule } from "./rules.ts";

/**
 * Node services the tests run their lint effects on, disposed after all tests.
 * @hime5 y8.test.inline-ranges.services
 */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/**
 * Index of the line that holds the three test sentences.
 * @hime5 y8.test.inline-ranges.third-sentence-line
 */
const THIRD_SENTENCE_LINE = 2;

/**
 * Column assumed when a finding has none.
 * @hime5 y8.test.inline-ranges.first-column
 */
const FIRST_COLUMN = 0;

/**
 * Markdown line whose middle sentence is wrapped in disable and enable comments, so findings before
 * and after must remain.
 * @hime5 y8.test.inline-ranges.sentences
 */
const SENTENCES =
  "# Title\n\nFirst * a * sentence. <!-- y8-disable MD037 -->Second * b * sentence.<!-- y8-enable MD037 --> Third * c * sentence.\n";

/**
 * Column where the sentence after the enable comment starts, separating findings inside the range
 * from those after it.
 * @hime5 y8.test.inline-ranges.column-of-third
 */
const columnOfThird = pipe(
  SENTENCES,
  Str.split("\n"),
  Arr.get(THIRD_SENTENCE_LINE),
  Option.flatMap(Str.indexOf("Third")),
  Option.getOrElse(() => FIRST_COLUMN),
);

test("a y8 comment stops the rule only between its two comments", () =>
  Effect.gen(function* ranged() {
    const diagnostics = yield* lintFiles(
      { "doc.md": SENTENCES },
      { rules: { "markdownlint/MD013": "off" } },
    );

    expect(
      pipe(
        diagnostics,
        Arr.map(
          ({ rule, column }) => `${rule} ${String((column ?? FIRST_COLUMN) > columnOfThird)}`,
        ),
      ),
    ).toStrictEqual([
      "markdownlint/MD037 false",
      "markdownlint/MD037 false",
      "markdownlint/MD037 true",
      "markdownlint/MD037 true",
    ]);
  }).pipe(services.runPromise));

test("reportUnusedDirectives reports a y8 comment that stops nothing", () =>
  Effect.gen(function* unused() {
    const files = { "doc.md": "# Title\n\n<!-- y8-disable-next-line MD009 -->\nClean line.\n" };
    const quiet = yield* lintFiles(files, {});

    expect(quiet).toStrictEqual([]);

    const reported = yield* lintFiles(files, { reportUnusedDirectives: true });

    expect(
      pipe(
        reported,
        Arr.map(({ path, rule }) => `${path} ${rule}`),
      ),
    ).toStrictEqual(["doc.md y8/unused-directive"]);
  }).pipe(services.runPromise));

/** Reports each heading, giving a TypeScript rule that fires on nodes. */
const reportHeading = (context: RuleContext): Visitors => ({
  heading: (node: MarkdownNode): void => {
    context.report({ node, message: "A heading" });
  },
});

/**
 * Plugin rule that flags every heading, to check comments stop node-based rules by name.
 * @hime5 y8.test.inline-ranges.every-heading
 */
const everyHeading = defineRule({
  meta: { description: "Report every heading" },
  create: reportHeading,
});

/**
 * Step from a zero-based line index to the one-based line number findings use.
 * @hime5 y8.test.inline-ranges.next-line
 */
const NEXT_LINE = 1;

/**
 * Reports each line that contains the word here outside a comment, giving a rule that reports by
 * line.
 */
const reportHere = (context: RuleContext): Visitors => ({
  document: (): void => {
    for (const [index, line] of context.lines.entries()) {
      if (Str.includes("here")(line) && !Str.startsWith("<!--")(line)) {
        context.report({ line: index + NEXT_LINE, message: "here" });
      }
    }
  },
});

/**
 * Plugin rule that flags the word here, to check range comments stop line-based rules by name.
 * @hime5 y8.test.inline-ranges.no-here
 */
const noHere = defineRule({ meta: { description: "Do not write here" }, create: reportHere });

/**
 * Lint config that turns on the two test plugin rules and turns off heading rules that would add
 * noise.
 * @hime5 y8.test.inline-ranges.scripted
 */
const SCRIPTED = {
  plugins: {
    local: definePlugin({ rules: { "every-heading": everyHeading } }),
    legacy: definePlugin({ rules: { "no-here": noHere } }),
  },
  rules: {
    "markdownlint/MD022": "off",
    "markdownlint/MD025": "off",
    "local/every-heading": "error",
    "legacy/no-here": "error",
  },
} as const;

test("a y8 comment stops plugin rules by name", () =>
  Effect.gen(function* scripted() {
    const text =
      "# One\n\n<!-- y8-disable-next-line local/every-heading -->\n## Two\n\n<!-- y8-disable legacy/no-here -->\nhere\n<!-- y8-enable legacy/no-here -->\nhere again\n";
    const diagnostics = yield* lintFiles({ "doc.md": text }, SCRIPTED);

    expect(
      pipe(
        diagnostics,
        Arr.map(({ rule, line }) => `${rule} ${String(line)}`),
      ),
    ).toStrictEqual(["local/every-heading 1", "legacy/no-here 9"]);
  }).pipe(services.runPromise));

test("a comment with no name stops every rule, whichever way it is written", () =>
  Effect.gen(function* everything() {
    const text = "# One\n\n<!-- y8-disable-next-line -->\n## Two\n";
    const diagnostics = yield* lintFiles({ "doc.md": text }, SCRIPTED);

    expect(
      pipe(
        diagnostics,
        Arr.map(({ rule, line }) => `${rule} ${String(line)}`),
      ),
    ).toStrictEqual(["local/every-heading 1"]);
  }).pipe(services.runPromise));

test("reportUnusedDirectives counts findings of TypeScript rules as use", () =>
  Effect.gen(function* used() {
    const text =
      "# One\n\n<!-- y8-disable-next-line local/every-heading -->\n## Two\n\n<!-- y8-disable-next-line local/every-heading -->\nPlain text.\n";
    const diagnostics = yield* lintFiles(
      { "doc.md": text },
      { ...SCRIPTED, reportUnusedDirectives: true },
    );

    expect(
      pipe(
        diagnostics,
        Arr.map(({ rule, line }) => `${rule} ${String(line)}`),
      ),
    ).toStrictEqual(["local/every-heading 1", "y8/unused-directive 6"]);
  }).pipe(services.runPromise));
