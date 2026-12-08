import { settingOf } from "@r_masseater/lint-host";
import type { Setting } from "@r_masseater/lint-host";
import { usageMeter } from "@r_masseater/node-repo/usage-meter";
import { Array as Arr, Match, Option, Record as Rec, String as Str, pipe } from "effect";

import type { BuiltinPlugin, Y8Config, Plugin, Rule, Severity } from "#/config/index.ts";

/**
 * Prefix of rules that markdownlint itself implements, which also applies to rule ids with no
 * prefix.
 * @hime5 y8.resolve.builtin
 */
export const BUILTIN = "markdownlint";

/**
 * Delimiter between a plugin prefix and a rule name in a rule id.
 * @hime5 y8.resolve.separator
 */
const SEPARATOR = "/";

/**
 * Index where the plugin prefix begins in a rule id.
 * @hime5 y8.resolve.start
 */
const START = 0;

export type { Setting } from "@r_masseater/lint-host";

/** A rule written in TypeScript, with its full id and configured setting. */
export interface ScriptRule {
  readonly id: string;
  readonly rule: Rule;
  readonly setting: Setting;
}

/** Severities of the rules of one native plugin, under the prefix the config gives it. */
export interface BuiltinRules {
  readonly name: BuiltinPlugin;
  readonly prefix: string;
  readonly rules: Readonly<Record<string, Severity>>;
}

/**
 * A config split into the markdownlint core settings, the script rules and the native plugin rules
 * to run.
 */
export interface Resolved {
  readonly core: Readonly<Record<string, unknown>>;
  readonly scripts: readonly ScriptRule[];
  readonly builtins: readonly BuiltinRules[];
}

/** The plugin prefix and rule name a rule id splits into. */
interface RuleId {
  readonly plugin: string;
  readonly name: string;
}

/** A plugin with the prefix it is registered under. */
type PluginEntry = readonly [string, Plugin];

/** Splits a rule id into plugin and name, treating an id with no prefix as a markdownlint rule. */
const ruleIdOf = (id: string): RuleId =>
  pipe(
    Str.indexOf(SEPARATOR)(id),
    Option.match({
      onNone: (): RuleId => ({ plugin: BUILTIN, name: id }),
      onSome: (slash): RuleId => ({
        plugin: Str.slice(START, slash)(id),
        name: Str.slice(slash + SEPARATOR.length)(id),
      }),
    }),
  );

/** Tells whether a rule is configured to run. */
const isOn = (setting: Setting): boolean => setting.severity !== "off";

/** Translates a severity into the word markdownlint uses for it. */
const coreSeverity = (severity: Severity): string =>
  Match.value(severity).pipe(
    Match.when("warn", () => "warning"),
    Match.orElse(() => "error"),
  );

/** Translates a rule setting into the value markdownlint's config expects. */
const coreEntry = (setting: Setting): unknown =>
  Match.value(setting.severity).pipe(
    Match.when("off", (): unknown => false),
    Match.orElse((severity): unknown => ({ ...setting.options, severity: coreSeverity(severity) })),
  );

/**
 * Setting a script rule gets when the config does not mention it.
 * @hime5 y8.resolve.enabled
 */
const ENABLED: Setting = settingOf("error");

/** Looks up the setting a config gives a rule of a plugin. */
const configured =
  (config: Y8Config, plugin: string) =>
  (name: string): Option.Option<Setting> =>
    pipe(config.rules ?? {}, Rec.get(`${plugin}${SEPARATOR}${name}`), Option.map(settingOf));

/** Lists the TypeScript rules of a plugin that are turned on, with their settings. */
const scriptRules =
  (config: Y8Config) =>
  ([plugin, value]: PluginEntry): readonly ScriptRule[] =>
    pipe(
      Rec.toEntries(value.rules ?? {}),
      Arr.map(([name, rule]): ScriptRule => ({
        id: `${plugin}${SEPARATOR}${name}`,
        rule,
        setting: Option.getOrElse(configured(config, plugin)(name), () => ENABLED),
      })),
      Arr.filter(({ setting }) => isOn(setting)),
    );

/** Collects the markdownlint core rule settings from a config. */
const builtinEntries = (config: Y8Config): Readonly<Record<string, unknown>> =>
  pipe(
    Rec.toEntries(config.rules ?? {}),
    Arr.map(([id, entry]) => ({ ...ruleIdOf(id), setting: settingOf(entry) })),
    Arr.filter(({ plugin }) => plugin === BUILTIN),
    Arr.map(({ name, setting }): readonly [string, unknown] => [name, coreEntry(setting)]),
    Rec.fromEntries,
  );

/** Collects the severities a config gives the rules of one plugin. */
const severities = (config: Y8Config, plugin: string): Readonly<Record<string, Severity>> =>
  pipe(
    Rec.toEntries(config.rules ?? {}),
    Arr.map(([id, entry]) => ({ ...ruleIdOf(id), setting: settingOf(entry) })),
    Arr.filter((rule) => rule.plugin === plugin),
    Arr.map(({ name, setting }): readonly [string, Severity] => [name, setting.severity]),
    Rec.fromEntries,
  );

/** Lists the rule severities of a native plugin, if the plugin is one. */
const builtinRules =
  (config: Y8Config) =>
  ([prefix, value]: PluginEntry): readonly BuiltinRules[] =>
    pipe(
      Option.fromNullishOr(value.builtin),
      Option.map((name): BuiltinRules => ({ name, prefix, rules: severities(config, prefix) })),
      Option.toArray,
    );

/**
 * Splits a config into what markdownlint, the script rules and the native plugins each need to run.
 */
export const resolve = (config: Y8Config): Resolved => {
  const plugins = Rec.toEntries(config.plugins ?? {});
  return {
    core: { default: true, ...builtinEntries(config) },
    scripts: pipe(
      Rec.toEntries(usageMeter(import.meta.url).plugins(config.plugins ?? {})),
      Arr.flatMap(scriptRules(config)),
    ),
    builtins: pipe(plugins, Arr.flatMap(builtinRules(config))),
  };
};

/**
 * Lists prefixes used in rule ids that no registered plugin provides, so typos in a config are
 * reported.
 */
export const unknownPlugins = (config: Y8Config): readonly string[] =>
  pipe(
    config.overrides ?? [],
    Arr.flatMap((override) => Rec.keys(override.rules)),
    Arr.appendAll(Rec.keys(config.rules ?? {})),
    Arr.map((id) => ruleIdOf(id).plugin),
    Arr.filter((plugin) => plugin !== BUILTIN && !Rec.has(config.plugins ?? {}, plugin)),
    Arr.dedupe,
  );
