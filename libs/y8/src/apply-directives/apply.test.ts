import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { array, boolean, constantFrom, oneof, record } from "fast-check";

import { native } from "#/native/index.ts";

import { applyDirectives } from "./apply.ts";

type Finding = Parameters<typeof applyDirectives>[0]["found"][number];

type Found = Finding & Readonly<{ line: number }>;

/** @hime5 y8.test.apply.runs */
const RUNS = 1000;

/** @hime5 y8.test.apply.one */
const ONE = 1;

/** @hime5 y8.test.apply.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 y8.test.apply.path */
const PATH = "docs/a.md";

/** @hime5 y8.test.apply.most-parts */
const MOST_PARTS = { maxLength: 3 };

/** @hime5 y8.test.apply.most-rows */
const MOST_ROWS = { maxLength: 7 };

/** @hime5 y8.test.apply.findings */
const FINDINGS = "findings";

/** @hime5 y8.test.apply.space */
const SPACE = " ";

/** @hime5 y8.test.apply.rules */
const RULES = ["a/one", "a/two"] as const;

/** @hime5 y8.test.apply.line-rule */
const LINE_RULE = "a/one";

/** @hime5 y8.test.apply.word */
interface Word {
  readonly kind: "word";
  readonly text: string;
}

/** @hime5 y8.test.apply.instruction */
interface Instruction {
  readonly kind: "comment";
  readonly action: string;
  readonly names: readonly string[];
  readonly text: string;
}

/** @hime5 y8.test.apply.row */
interface Row {
  readonly parts: readonly (Word | Instruction)[];
  readonly hasLineFinding: boolean;
}

/** @hime5 y8.test.apply.container */
interface Container {
  readonly first: string;
  readonly rest: string;
}

/** @hime5 y8.test.apply.plan */
interface Plan {
  readonly container: Container;
  readonly ending: string;
  readonly rows: readonly Row[];
}

/** @hime5 y8.test.apply.placed */
interface Placed<Part> {
  readonly part: Part;
  readonly line: number;
  readonly column: number;
  readonly after: number;
}

/** @hime5 y8.test.apply.word-arbitrary */
const word = constantFrom(...RULES).map((text): Word => ({ kind: "word", text }));

/** @hime5 y8.test.apply.instruction-arbitrary */
const instruction = record({
  action: constantFrom("disable", "disable", "enable", "disable-line", "disable-next-line"),
  names: constantFrom([], [], ["a/one"], ["A/TWO"], ["a/two", "a/one"], ["a/none", "a/one"]),
}).map(({ action, names }): Instruction => ({
  kind: "comment",
  action,
  names,
  text: Arr.join(["<!--", `y8-${action}`, ...names, "-->"], SPACE),
}));

/** @hime5 y8.test.apply.row-arbitrary */
const row = record({
  parts: array(oneof(word, instruction), MOST_PARTS),
  hasLineFinding: boolean(),
});

const prefixOf = ({ first, rest }: Container, index: number): string =>
  pipe(
    [first],
    Arr.get(index),
    Option.getOrElse(() => rest),
  );

const lineOf = (container: Container, { parts }: Row, index: number): string =>
  `${prefixOf(container, index)}${pipe(
    parts,
    Arr.map(({ text }) => text),
    Arr.join(SPACE),
  )}`;

const linesOf = ({ container, rows }: Plan): readonly string[] =>
  pipe(
    rows,
    Arr.map((given, index) => lineOf(container, given, index)),
  );

const placedOf = ({ container, rows }: Plan): readonly Placed<Word | Instruction>[] =>
  pipe(
    rows,
    Arr.flatMap(({ parts }, index) => {
      const [, placed] = Arr.mapAccum(
        parts,
        prefixOf(container, index).length + ONE,
        (column, part) => {
          const after = column + part.text.length;
          return [after + SPACE.length, { part, line: index + ONE, column, after }];
        },
      );
      return placed;
    }),
  );

const isWord = (placed: Placed<Word | Instruction>): placed is Placed<Word> =>
  placed.part.kind === "word";

const isInstruction = (placed: Placed<Word | Instruction>): placed is Placed<Instruction> =>
  placed.part.kind === "comment";

const foundIn = (plan: Plan): readonly Found[] => [
  ...pipe(
    placedOf(plan),
    Arr.filter(isWord),
    Arr.map(({ part, line, column }) => ({
      file: PATH,
      rule: part.text,
      line,
      column,
      message: "word",
    })),
  ),
  ...pipe(
    plan.rows,
    Arr.map(({ hasLineFinding }, index) => ({ hasLineFinding, line: index + ONE })),
    Arr.filter(({ hasLineFinding }) => hasLineFinding),
    Arr.map(({ line }) => ({ file: PATH, rule: LINE_RULE, line, message: "line" })),
  ),
];

const isNamed =
  (rule: string) =>
  ({ part: { names } }: Placed<Instruction>): boolean =>
    Arr.isReadonlyArrayEmpty(names) ||
    pipe(
      names,
      Arr.some((name) => Str.toLowerCase(name) === rule),
    );

const targetOf = ({ rows }: Plan, { line }: Placed<Instruction>): number =>
  pipe(
    rows,
    Arr.drop(line),
    Arr.findFirstIndex(({ parts }) =>
      pipe(
        parts,
        Arr.some(({ kind }) => kind === "word"),
      ),
    ),
    Option.match({ onNone: () => line, onSome: (index) => line + index + ONE }),
  );

const openAt =
  (instructions: readonly Placed<Instruction>[], { rule, line }: Found) =>
  (at: number): readonly Placed<Instruction>[] =>
    pipe(
      instructions,
      Arr.filter(isNamed(rule)),
      Arr.filter((given) => given.line < line || (given.line === line && given.column <= at)),
      Arr.reverse,
      Arr.takeWhile((given) => given.part.action !== "enable"),
      Arr.filter((given) => given.part.action === "disable"),
      Arr.filter((given) => given.line < line || given.after <= at),
    );

const columnsOf = (plan: Plan, { line, column }: Found): readonly number[] =>
  pipe(
    Option.fromNullishOr(column),
    Option.match({
      onSome: (at) => [at],
      onNone: () =>
        pipe(
          linesOf(plan),
          Arr.get(line - ONE),
          Option.map(({ length }) => Arr.range(ONE, length + ONE)),
          Option.getOrElse(() => [ONE]),
        ),
    }),
  );

const stoppersOf =
  (plan: Plan, instructions: readonly Placed<Instruction>[]) =>
  (finding: Found): readonly Placed<Instruction>[] => {
    const { line } = finding;
    const ofLine = pipe(
      instructions,
      Arr.filter(isNamed(finding.rule)),
      Arr.filter(
        (given) =>
          (given.part.action === "disable-line" && given.line === line) ||
          (given.part.action === "disable-next-line" &&
            given.line < line &&
            line <= targetOf(plan, given)),
      ),
    );
    return [
      ...ofLine,
      ...pipe(columnsOf(plan, finding), Arr.flatMap(openAt(instructions, finding))),
    ];
  };

const unusedOf =
  (stopped: ReadonlyMap<Found, readonly Placed<Instruction>[]>) =>
  (given: Placed<Instruction>): readonly string[] => {
    const rules = pipe(
      Arr.fromIterable(stopped),
      Arr.filter(([, stoppers]) => pipe(stoppers, Arr.contains(given))),
      Arr.map(([{ rule }]) => rule),
    );
    return Arr.match(given.part.names, {
      onEmpty: () =>
        pipe(
          ["all rules"],
          Arr.filter(() => Arr.isReadonlyArrayEmpty(rules)),
        ),
      onNonEmpty: Arr.filter(
        (name) =>
          !pipe(
            rules,
            Arr.some((rule) => rule === Str.toLowerCase(name)),
          ),
      ),
    });
  };

const shownOf = ({ rule, line, column, message }: Finding): string =>
  `${String(line)}:${String(column)} ${rule} ${message}`;

const unusedAt =
  ({ line, column }: Placed<Instruction>) =>
  (name: string): string =>
    shownOf({
      file: PATH,
      rule: "y8/unused-directive",
      line,
      column,
      message: `A y8 comment disables a rule that reports nothing in its range: ${name} reports nothing in the range of this comment`,
    });

const expectedOf = (plan: Plan): readonly string[] => {
  const instructions = pipe(placedOf(plan), Arr.filter(isInstruction));
  const found = foundIn(plan);
  const stoppers = stoppersOf(plan, instructions);
  const stopped = new Map(
    pipe(
      found,
      Arr.map((finding) => [finding, stoppers(finding)]),
    ),
  );
  return [
    ...pipe(
      found,
      Arr.filter((finding) => Arr.isReadonlyArrayEmpty(stopped.get(finding) ?? [])),
      Arr.map(shownOf),
    ),
    ...pipe(
      instructions,
      Arr.filter(({ part }) => part.action !== "enable"),
      Arr.flatMap((given) => pipe(unusedOf(stopped)(given), Arr.map(unusedAt(given)))),
    ),
  ];
};

oracleProperty({
  id: "y8.apply-directives",
  owns: ["src/apply-directives/apply.ts#applyDirectives"],
  law: {
    statement:
      "A finding is left out exactly when a y8 comment that names its rule, or no rule, covers it. A disable comment covers what is after it up to the next enable comment for the rule, a disable-line comment covers its own line, and a disable-next-line comment covers the lines after it up to the first that holds more than such comments. A finding without a column is its whole line. A name in a comment that covers no finding of its rule is reported.",
    authority:
      "The lint-markdown skill: the y8- comments stop any rule by its id, between the two comments and from the column of the finding, and reportUnusedDirectives reports a comment that stops nothing.",
    limits:
      "Lines hold rule names and comments, in no container, in a quote or in a list item. Comments in code are covered by the tests of the files that hold them.",
  },
  histories: {
    arbitrary: record({
      container: constantFrom(
        { first: "", rest: "" },
        { first: "> ", rest: "> " },
        { first: "- ", rest: "  " },
      ),
      ending: constantFrom("\n", "\r\n", "\r"),
      rows: array(row, MOST_ROWS),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: expectedOf,
  driver: (plan, observe) =>
    Effect.gen(function* driver() {
      const addon = yield* native;
      const text = pipe(linesOf(plan), Arr.join(plan.ending));
      const outputs = addon.parseTexts([{ path: PATH, text }], { tree: false, comments: true });
      const left = applyDirectives({ outputs, found: foundIn(plan), reportsUnused: true });
      observe(FINDINGS, pipe(left, Arr.map(shownOf)));
    }).pipe(Effect.runPromise),
  check: (_plan, observations, expected) => {
    const findings = pipe(
      observations,
      Arr.findFirst(({ checkpoint }) => checkpoint === FINDINGS),
      Option.map(({ value }) => value),
      Option.getOrUndefined,
    );
    return differs(FINDINGS, "findings left and unused names", findings, expected) ?? pass;
  },
});
