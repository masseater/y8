import { selects } from "@r_masseater/path-kit";
import { Array as Arr, Function as Fn, Option, Record as Rec, pipe } from "effect";

import type { Override, RuleEntry, Y8Config } from "#/config/index.ts";

/**
 * Joins the indexes of the overrides that apply to a file into one grouping key.
 * @hime5 y8.override.key-separator
 */
const KEY_SEPARATOR = ",";

/**
 * Argument count of the data-first call, which lets the grouping be called either way.
 * @hime5 y8.override.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Files that share the same matching overrides, with the config that results for them. */
export interface FileGroup {
  readonly config: Y8Config;
  readonly files: readonly string[];
}

/** Rule entries by id. */
type Rules = Readonly<Record<string, RuleEntry>>;

/** A file with the indexes of the overrides that apply to it. */
interface Member {
  readonly path: string;
  readonly indexes: readonly number[];
}

/** Tells whether an override's file patterns select a path. */
const applies =
  (path: string) =>
  (override: Override): boolean =>
    selects(override.files)(path);

/** Positions of every override that applies to a path. */
const matchingIndexes = (config: Y8Config, path: string): readonly number[] =>
  pipe(
    config.overrides ?? [],
    Arr.flatMap((override, index) =>
      Option.toArray(Option.liftPredicate(index, () => applies(path)(override))),
    ),
  );

/** Rule entries an override sets. */
const entriesOf = (override: Override): readonly (readonly [string, RuleEntry])[] =>
  Rec.toEntries(override.rules);

/** Applies overrides over base rules, later entries winning. */
const rulesWith = (base: Rules, overrides: readonly Override[]): Rules =>
  pipe(overrides, Arr.flatMap(entriesOf), Arr.prependAll(Rec.toEntries(base)), Rec.fromEntries);

/** Picks the overrides at the given positions. */
const overridesAt =
  (overrides: readonly Override[]) =>
  (indexes: readonly number[]): readonly Override[] =>
    pipe(
      indexes,
      Arr.flatMap((index) => Option.toArray(Arr.get(overrides, index))),
    );

/** Builds the config a file gets once the overrides that match it are applied. */
const configWith = (config: Y8Config, indexes: readonly number[]): Y8Config => {
  const { overrides = [], ...base } = config;
  return { ...base, rules: rulesWith(base.rules ?? {}, overridesAt(overrides)(indexes)) };
};

/** Grouping key of a file, made from the overrides that apply to it. */
const keyOf = (member: Member): string =>
  pipe(member.indexes, Arr.map(String), Arr.join(KEY_SEPARATOR));

/** Turns files that share their overrides into one group with its resulting config. */
const groupOf =
  (config: Y8Config) =>
  (members: Arr.NonEmptyReadonlyArray<Member>): FileGroup => ({
    config: configWith(config, Arr.headNonEmpty(members).indexes),
    files: pipe(
      members,
      Arr.map((member) => member.path),
    ),
  });

/**
 * Groups files by the overrides that apply to them, so each group is linted once with one config.
 */
export const groupByOverrides: {
  (files: readonly string[]): (config: Y8Config) => readonly FileGroup[];
  (config: Y8Config, files: readonly string[]): readonly FileGroup[];
} = Fn.dual(DATA_FIRST_ARITY, (config: Y8Config, files: readonly string[]): readonly FileGroup[] =>
  pipe(
    files,
    Arr.map((path): Member => ({ path, indexes: matchingIndexes(config, path) })),
    Arr.groupBy(keyOf),
    Rec.values,
    Arr.map(groupOf(config)),
  ),
);
