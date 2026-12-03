import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { Array as Arr, Effect, ManagedRuntime, Option, String as Str, pipe } from "effect";
import type { Rule as MarkdownlintRule } from "markdownlint";
import { afterAll, expect, test } from "vite-plus/test";

import { definePlugin, defineRule } from "./index.ts";
import type { MarkdownNode, RuleContext, Visitors } from "./index.ts";
import { lintFiles } from "./lint.test.support.ts";

const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

const THIRD_SENTENCE_LINE = 2;
const FIRST_COLUMN = 0;

const SENTENCES =
  "# Title\n\nFirst * a * sentence. <!-- y8-disable MD037 -->Second * b * sentence.<!-- y8-enable MD037 --> Third * c * sentence.\n";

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

const reportHeading = (context: RuleContext): Visitors => ({
  heading: (node: MarkdownNode): void => {
    context.report({ node, message: "A heading" });
  },
});

const everyHeading = defineRule({
  meta: { description: "Report every heading" },
  create: reportHeading,
});

const NEXT_LINE = 1;

const noHere: MarkdownlintRule = {
  names: ["no-here"],
  description: "Do not write here",
  tags: ["text"],
  parser: "none",
  function: (params, onError) => {
    for (const [index, line] of params.lines.entries()) {
      if (Str.includes("here")(line)) {
        onError({ lineNumber: index + NEXT_LINE, detail: "here" });
      }
    }
  },
};

const SCRIPTED = {
  plugins: {
    local: definePlugin({ rules: { "every-heading": everyHeading } }),
    legacy: definePlugin({ markdownlintRules: [noHere] }),
  },
  rules: {
    "markdownlint/MD022": "off",
    "markdownlint/MD025": "off",
    "local/every-heading": "error",
    "legacy/no-here": "error",
  },
} as const;

test("a y8 comment stops TypeScript and markdownlint custom rules by name", () =>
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
