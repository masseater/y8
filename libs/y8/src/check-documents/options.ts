import { Array as Arr, Option, Predicate, pipe } from "effect";

import type { RuleContext } from "#/config/index.ts";

/** Name of a rule option together with the value used when it is missing. */
export interface OptionKey<Value> {
  readonly key: string;
  readonly fallback: Value;
}

/** Guards that an option value is an array. */
const isList = (value: unknown): value is readonly unknown[] => Arr.isArray(value);

/** Keeps only the text entries of an option array. */
const strings = (value: readonly unknown[]): readonly string[] =>
  pipe(value, Arr.filter(Predicate.isString));

/** Reads a rule option and keeps it only when it passes the given guard. */
const optionAs =
  <Value>(guard: (value: unknown) => value is Value) =>
  (key: string) =>
  (context: RuleContext): Option.Option<Value> =>
    pipe(Option.fromNullishOr(context.options[key]), Option.filter(guard));

/** Reads a rule option that holds text, if set. */
export const stringOption = optionAs(Predicate.isString);

/** Reads a rule option that holds a list of text, falling back when it is missing. */
export const stringsOption =
  ({ key, fallback }: OptionKey<readonly string[]>) =>
  (context: RuleContext): readonly string[] =>
    pipe(
      optionAs(isList)(key)(context),
      Option.map(strings),
      Option.getOrElse(() => fallback),
    );

/**
 * Reads a rule option that holds a list of text lists, such as alternative heading names per
 * section.
 */
export const stringListsOption =
  (key: string) =>
  (context: RuleContext): readonly (readonly string[])[] =>
    pipe(
      optionAs(isList)(key)(context),
      Option.map((items) => pipe(items, Arr.filter(isList), Arr.map(strings))),
      Option.getOrElse((): readonly (readonly string[])[] => []),
    );

/** Reads a numeric rule option, falling back when it is missing. */
export const numberOption =
  ({ key, fallback }: OptionKey<number>) =>
  (context: RuleContext): number =>
    pipe(
      optionAs(Predicate.isNumber)(key)(context),
      Option.getOrElse(() => fallback),
    );
