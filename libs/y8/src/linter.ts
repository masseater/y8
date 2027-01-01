import { MARKDOWN_EXTENSION } from "@r_masseater/glossary";
import { defineTool } from "@r_masseater/vpa";
import { defineLinter } from "@r_masseater/vpa-lintframe";

import type { DefinedRule, OptionFields, Rule } from "#/run-rules/index.ts";
import manifest from "#package.json" with { type: "json" };

import { lint } from "./lint.ts";
import { OwnSchema } from "./settings.ts";

type Frame = ReturnType<typeof defineLinter<Rule, typeof OwnSchema.fields>>;

/** @hime5 y8.linter.linter */
const linter: Frame = defineLinter({
  files: [`**/*${MARKDOWN_EXTENSION}`],
  scope: "file",
  settings: OwnSchema,
  lint,
});

/** @hime5 y8.linter.y8 */
const Y8: ReturnType<typeof defineTool<"y8", Frame["settings"]["Type"], unknown>> = defineTool({
  key: "y8",
  manifest,
  module: import.meta.url,
  settings: linter.settings,
  takes: "pathspecs",
  fixes: true,
  check: linter.check,
  rules: linter.rules,
});

type Y8Settings = (typeof Y8)["settings"]["Type"];

declare module "vite" {
  interface UserConfig {
    readonly y8?: Y8Settings;
  }
}

/** @stability experimental */
export const y8 = (): typeof Y8 => Y8;

export const defineRule = <Fields extends OptionFields>(
  rule: DefinedRule<Fields>,
): DefinedRule<Fields> => linter.defineRule(rule);

export const definePlugin: Frame["definePlugin"] = linter.definePlugin;

export const nativePlugin: Frame["nativePlugin"] = linter.nativePlugin;
