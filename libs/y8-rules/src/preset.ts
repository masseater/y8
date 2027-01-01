import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import type { Rule } from "./y8-types.ts";

type RuleEntry = NonNullable<
  Parameters<ReturnType<typeof defineLinter>["check"]>[0]["settings"]["rules"]
>[string];

/** @hime5 y8-rules.preset.rule-id-separator */
const ID_SEPARATOR = "/";

/** @hime5 y8-rules.preset.rules */
export type Rules = Readonly<Record<string, RuleEntry>>;

/** @hime5 y8-rules.preset.rule-set */
export interface RuleSet {
  readonly plugin: string;
  readonly rules: Readonly<Record<string, Rule>>;
}

const idOf = (plugin: string, name: string): string => `${plugin}${ID_SEPARATOR}${name}`;

export const turnedByName =
  (entry: RuleEntry) =>
  (plugin: string, names: readonly string[]): Rules =>
    pipe(
      names,
      Arr.map((name): readonly [string, RuleEntry] => [idOf(plugin, name), entry]),
      Rec.fromEntries,
    );

export const turned =
  (entry: RuleEntry) =>
  ({ plugin, rules }: RuleSet): Rules =>
    turnedByName(entry)(plugin, Rec.keys(rules));

export const withOptions =
  (plugin: string) =>
  (name: string, options: Readonly<Record<string, unknown>>): Rules => ({
    [idOf(plugin, name)]: ["error", options],
  });

export const whenGiven =
  <Value>(build: (value: Value) => Rules) =>
  (value: Value | undefined): Rules =>
    pipe(Option.fromNullishOr(value), Option.match({ onNone: (): Rules => ({}), onSome: build }));
