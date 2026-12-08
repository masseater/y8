import { settingOf } from "@r_masseater/lint-host";
import type { Setting } from "@r_masseater/lint-host";
import { usageMeter } from "@r_masseater/node-repo/usage-meter";
import { Array as Arr, Match, Option, Record as Rec, String as Str, pipe } from "effect";

import type { BuiltinPlugin, Y8Config, Plugin, Rule, Severity } from "#/config/index.ts";

/** @hime5 y8.resolve.builtin Prefix of rules that markdownlint itself implements, which also applies to rule ids with no prefix. */
export const BUILTIN = "markdownlint";

/** @hime5 y8.resolve.separator Delimiter between a plugin prefix and a rule name in a rule id. */
const SEPARATOR = "/";

/** @hime5 y8.resolve.start Index where the plugin prefix begins in a rule id. */
const START = 0;

export type { Setting } from "@r_masseater/lint-host";

export interface ScriptRule {
  readonly id: string;
  readonly rule: Rule;
  readonly setting: Setting;
}

export interface BuiltinRules {
  readonly name: BuiltinPlugin;
  readonly prefix: string;
  readonly rules: Readonly<Record<string, Severity>>;
}

export interface Resolved {
  readonly core: Readonly<Record<string, unknown>>;
  readonly scripts: readonly ScriptRule[];
  readonly builtins: readonly BuiltinRules[];
}

interface RuleId {
  readonly plugin: string;
  readonly name: string;
}

type PluginEntry = readonly [string, Plugin];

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

const isOn = (setting: Setting): boolean => setting.severity !== "off";

const coreSeverity = (severity: Severity): string =>
  Match.value(severity).pipe(
    Match.when("warn", () => "warning"),
    Match.orElse(() => "error"),
  );

const coreEntry = (setting: Setting): unknown =>
  Match.value(setting.severity).pipe(
    Match.when("off", (): unknown => false),
    Match.orElse((severity): unknown => ({ ...setting.options, severity: coreSeverity(severity) })),
  );

/** @hime5 y8.resolve.enabled Setting a script rule gets when the config does not mention it. */
const ENABLED: Setting = settingOf("error");

const configured =
  (config: Y8Config, plugin: string) =>
  (name: string): Option.Option<Setting> =>
    pipe(config.rules ?? {}, Rec.get(`${plugin}${SEPARATOR}${name}`), Option.map(settingOf));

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

const builtinEntries = (config: Y8Config): Readonly<Record<string, unknown>> =>
  pipe(
    Rec.toEntries(config.rules ?? {}),
    Arr.map(([id, entry]) => ({ ...ruleIdOf(id), setting: settingOf(entry) })),
    Arr.filter(({ plugin }) => plugin === BUILTIN),
    Arr.map(({ name, setting }): readonly [string, unknown] => [name, coreEntry(setting)]),
    Rec.fromEntries,
  );

const severities = (config: Y8Config, plugin: string): Readonly<Record<string, Severity>> =>
  pipe(
    Rec.toEntries(config.rules ?? {}),
    Arr.map(([id, entry]) => ({ ...ruleIdOf(id), setting: settingOf(entry) })),
    Arr.filter((rule) => rule.plugin === plugin),
    Arr.map(({ name, setting }): readonly [string, Severity] => [name, setting.severity]),
    Rec.fromEntries,
  );

const builtinRules =
  (config: Y8Config) =>
  ([prefix, value]: PluginEntry): readonly BuiltinRules[] =>
    pipe(
      Option.fromNullishOr(value.builtin),
      Option.map((name): BuiltinRules => ({ name, prefix, rules: severities(config, prefix) })),
      Option.toArray,
    );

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

export const unknownPlugins = (config: Y8Config): readonly string[] =>
  pipe(
    config.overrides ?? [],
    Arr.flatMap((override) => Rec.keys(override.rules)),
    Arr.appendAll(Rec.keys(config.rules ?? {})),
    Arr.map((id) => ruleIdOf(id).plugin),
    Arr.filter((plugin) => plugin !== BUILTIN && !Rec.has(config.plugins ?? {}, plugin)),
    Arr.dedupe,
  );
