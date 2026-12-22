import { defineTool } from "@r_masseater/vpa";
import { defineLinter } from "@r_masseater/vpa-lintframe";

import type { Rule } from "#/config/index.ts";
import manifest from "#package.json" with { type: "json" };

import { lint } from "./lint.ts";
import { OwnSchema } from "./settings.ts";

type Frame = ReturnType<typeof defineLinter<Rule, typeof OwnSchema.fields>>;

/** @hime5 y8.linter.linter */
const linter: Frame = defineLinter({
  files: ["**/*.md"],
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
  check: linter.check,
});

/** @stability experimental */
export const y8 = (): typeof Y8 => Y8;

/** @stability experimental */
export const checkRepository: Frame["check"] = linter.check;

export const defineRule: Frame["defineRule"] = linter.defineRule;

export const definePlugin: Frame["definePlugin"] = linter.definePlugin;

export const nativePlugin: Frame["nativePlugin"] = linter.nativePlugin;
