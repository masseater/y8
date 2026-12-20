import { defineTool } from "@r_masseater/vpa";
import { defineLinter } from "@r_masseater/vpa-lintframe";
import { Schema } from "effect";

import type { Rule } from "#/config/index.ts";
import manifest from "#package.json" with { type: "json" };

import { lint } from "./lint.ts";

/** @hime5 y8.linter.own */
const OwnSchema = Schema.Struct({
  inlineConfig: Schema.optionalKey(Schema.Boolean),
  reportUnusedDirectives: Schema.optionalKey(Schema.Boolean),
});

/**
 * @hime5 y8.linter.linter
 * @stability experimental
 */
export const linter = defineLinter<Rule, typeof OwnSchema.fields>({
  files: ["**/*.md"],
  scope: "file",
  settings: OwnSchema,
  lint,
});

/** @hime5 y8.linter.y8 */
export const y8 = defineTool({
  key: "y8",
  manifest,
  module: import.meta.url,
  settings: linter.settings,
  check: linter.check,
});

export const { defineRule, definePlugin, nativePlugin } = linter;
