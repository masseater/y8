import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect, ManagedRuntime, Option, String as Str, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { definePlugin, defineRule } from "./index.ts";
import type { y8 } from "./index.ts";
import { testRepository } from "./testing.ts";

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type TestRepository = Effect.Success<ReturnType<typeof testRepository>>;

type Files = Parameters<typeof testRepository>[0];

type ToolError = Effect.Error<ReturnType<typeof testRepository>>;

/** @hime5 y8.test.lint-again.needs */
type Needs = Effect.Services<ReturnType<TestRepository["lint"]>>;

/** @hime5 y8.test.lint-again.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 y8.test.lint-again.todo-rule */
const noTodo = defineRule({
  meta: { description: "Leaves no TODO" },
  create: (context) => ({
    text: (node): void => {
      for (const at of Option.toArray(Str.indexOf("TODO")(context.textOf(node)))) {
        const { line, column } = context.positionOf(node.start + at);
        context.report({ line, column, message: "TODO is left" });
      }
    },
  }),
});

/** @hime5 y8.test.lint-again.guide-rule */
const guideTitle = defineRule({
  meta: { description: "Names the first line of the guide", readsOtherFiles: true },
  create: (context) => ({
    heading: (node): void => {
      const { line } = context.positionOf(node.start);
      const guide = context.readText("guide.txt") ?? "no guide";
      context.report({ line, message: Str.trim(guide) });
    },
  }),
});

/** @hime5 y8.test.lint-again.settings */
const SETTINGS: Y8Settings = {
  plugins: { local: definePlugin({ rules: { "no-todo": noTodo, "guide-title": guideTitle } }) },
  rules: { "local/no-todo": "error", "local/guide-title": "error" },
  reportUnusedDirectives: true,
};

/** @hime5 y8.test.lint-again.not-utf8 */
const NOT_UTF8 = Buffer.from("# \u00FF\n", "latin1");

/** @hime5 y8.test.lint-again.disabling */
const DISABLING = "<!-- y8-disable-next-line local/no-todo -->\n";

/** @hime5 y8.test.lint-again.step */
interface Step {
  readonly changed: Files;
  readonly found: readonly string[];
}

/** @hime5 y8.test.lint-again.steps */
const STEPS: readonly Step[] = [
  {
    changed: { "a.md": "# A\n\nTODO\n", "b.md": NOT_UTF8, "c.md": `${DISABLING}done\n` },
    found: [
      "a.md:1 no guide",
      "a.md:3 TODO is left",
      "b.md:1 y8/utf8",
      "c.md:1 y8/unused-directive",
    ],
  },
  {
    changed: {},
    found: [
      "a.md:1 no guide",
      "a.md:3 TODO is left",
      "b.md:1 y8/utf8",
      "c.md:1 y8/unused-directive",
    ],
  },
  {
    changed: { "guide.txt": "The guide\n" },
    found: [
      "a.md:1 The guide",
      "a.md:3 TODO is left",
      "b.md:1 y8/utf8",
      "c.md:1 y8/unused-directive",
    ],
  },
  {
    changed: { "b.md": "# B\n", "c.md": `${DISABLING}TODO\n` },
    found: ["a.md:1 The guide", "a.md:3 TODO is left", "b.md:1 The guide"],
  },
  {
    changed: { "a.md": "done\n", "guide.txt": "Another guide\n" },
    found: ["b.md:1 Another guide"],
  },
];

const shownOf = ({ file, line, rule, message }: Finding): string => {
  if (Str.startsWith("local/")(rule)) {
    return `${file}:${String(line)} ${message}`;
  }
  return `${file}:${String(line)} ${rule}`;
};

const checkedAfter =
  ({ write, lint }: TestRepository) =>
  ({ changed }: Step): Effect.Effect<readonly string[], ToolError, Needs> =>
    write(changed).pipe(
      Effect.andThen(lint(SETTINGS)),
      Effect.map((findings) => pipe(findings, Arr.map(shownOf), Arr.sortBy(Str.Order))),
    );

test("a check that remembers findings reports what a first check would", () =>
  Effect.gen(function* again() {
    const repository = yield* testRepository({});
    const found = yield* Effect.forEach(STEPS, checkedAfter(repository), { concurrency: 1 });

    expect(found).toStrictEqual(
      pipe(
        STEPS,
        Arr.map((step) => step.found),
      ),
    );
  }).pipe(Effect.scoped, services.runPromise));
