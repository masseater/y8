import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import type { Rule, RuleEntry } from "#/config/index.ts";

/**
 * Character placed between a plugin name and a rule name to form a full rule id.
 * @hime5 y8.preset.rule-id-separator
 */
const SEPARATOR = "/";

/** Rule entries of a config, keyed by full rule id. */
export type Rules = Readonly<Record<string, RuleEntry>>;

/** A plugin with the rules it provides, from which preset rule entries are built. */
export interface RuleSet {
  readonly plugin: string;
  readonly rules: Readonly<Record<string, Rule>>;
}

/** Joins a plugin and a rule into the full id a config uses. */
const idOf = (plugin: string, name: string): string => `${plugin}${SEPARATOR}${name}`;

/** Sets every rule of a plugin to one entry, such as turning them all on or off. */
export const turned =
  (entry: RuleEntry) =>
  ({ plugin, rules }: RuleSet): Rules =>
    pipe(
      Rec.keys(rules),
      Arr.map((name): readonly [string, RuleEntry] => [idOf(plugin, name), entry]),
      Rec.fromEntries,
    );

/** Enables one rule of a plugin as an error with the given options. */
export const withOptions =
  (plugin: string) =>
  (name: string, options: Readonly<Record<string, unknown>>): Rules => ({
    [idOf(plugin, name)]: ["error", options],
  });

/**
 * Builds rule entries from an option only when the caller supplied it, giving nothing otherwise.
 */
export const whenGiven =
  <Value>(build: (value: Value) => Rules) =>
  (value: Value | undefined): Rules =>
    pipe(Option.fromNullishOr(value), Option.match({ onNone: (): Rules => ({}), onSome: build }));
