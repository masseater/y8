import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import type { Rule, RuleEntry } from "#/config/index.ts";

/** @hime5 y8.preset.rule-id-separator Character placed between a plugin name and a rule name to form a full rule id. */
const SEPARATOR = "/";

export type Rules = Readonly<Record<string, RuleEntry>>;

export interface RuleSet {
  readonly plugin: string;
  readonly rules: Readonly<Record<string, Rule>>;
}

const idOf = (plugin: string, name: string): string => `${plugin}${SEPARATOR}${name}`;

export const turned =
  (entry: RuleEntry) =>
  ({ plugin, rules }: RuleSet): Rules =>
    pipe(
      Rec.keys(rules),
      Arr.map((name): readonly [string, RuleEntry] => [idOf(plugin, name), entry]),
      Rec.fromEntries,
    );

export const withOptions =
  (plugin: string) =>
  (name: string, options: Readonly<Record<string, unknown>>): Rules => ({
    [idOf(plugin, name)]: ["error", options],
  });

export const whenGiven =
  <Value>(build: (value: Value) => Rules) =>
  (value: Value | undefined): Rules =>
    pipe(Option.fromNullishOr(value), Option.match({ onNone: (): Rules => ({}), onSome: build }));
