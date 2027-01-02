import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Option, Order, String as Str, pipe } from "effect";
import { constantFrom, record, string } from "fast-check";

import { editBetween } from "./edit-between.ts";

type Edit = ReturnType<typeof editBetween>;

/** @hime5 y8-rules.test.edit-between.runs */
const RUNS = 1000;

/** @hime5 y8-rules.test.edit-between.one */
const ONE = 1;

/** @hime5 y8-rules.test.edit-between.edit */
const EDIT = "edit";

/** @hime5 y8-rules.test.edit-between.text */
const text = string({ maxLength: 5, unit: constantFrom("a", "b") });

const countTo = (end: number): readonly number[] => Arr.makeBy(end + ONE, (at) => at);

/** @hime5 y8-rules.test.edit-between.shortest-first */
const shortestFirst = Order.combine(
  Order.mapInput(Order.Number, ([, deleted]: Edit) => deleted),
  Order.mapInput(Order.Number, ([start]: Edit) => -start),
);

const everyEdit = (before: string, after: string): readonly Edit[] =>
  pipe(
    countTo(before.length),
    Arr.flatMap((start) =>
      pipe(
        countTo(before.length - start),
        Arr.flatMap((deleted): readonly Edit[] => {
          const kept = before.length - start - deleted;
          const inserted = Str.slice(start, after.length - kept)(after);
          const edited = `${Str.takeLeft(before, start)}${inserted}${Str.takeRight(before, kept)}`;
          return pipe(
            [[start, deleted, inserted] as const],
            Arr.filter(() => edited === after),
          );
        }),
      ),
    ),
  );

oracleProperty({
  id: "y8-rules.record-markdownlint.edit-between",
  owns: ["src/record-markdownlint/edit-between.ts#editBetween"],
  law: {
    statement:
      "editBetween gives the edit that turns the first text into the second and deletes the least, and the last of these when several do.",
    authority: "The edits in tests/fixtures/fixes.json, which the conformance tests apply.",
    limits: "Texts hold at most five letters out of two.",
  },
  histories: {
    arbitrary: record({ before: text, after: text }),
    runs: RUNS,
    fixedSeeds: [ONE],
  },
  model: ({ before, after }) =>
    pipe(everyEdit(before, after), Arr.sortBy(shortestFirst), Arr.head, Option.getOrUndefined),
  driver: ({ before, after }, observe) => {
    observe(EDIT, editBetween(before, after));
  },
  check: (_plan, observations, expected) =>
    differs(
      EDIT,
      "shortest edit",
      pipe(
        observations,
        Arr.head,
        Option.map(({ value }) => value),
        Option.getOrUndefined,
      ),
      expected,
    ) ?? pass,
});
