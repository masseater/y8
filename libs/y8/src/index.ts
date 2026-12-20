import type { LintSettings } from "@r_masseater/vpa-lintframe";

import type { Rule } from "#/config/index.ts";
import type { Own } from "#/lint.ts";

/** @hime5 y8.index.y8-settings */
export type Y8Settings = LintSettings<Rule, Own>;

declare module "vite" {
  interface UserConfig {
    readonly y8?: Y8Settings;
  }
}

export { y8, linter, defineRule, definePlugin, nativePlugin } from "./linter.ts";
export { linksIn } from "#/run-rules/index.ts";
export type { LinkAt } from "#/run-rules/index.ts";
export type {
  Frontmatter,
  MarkdownNode,
  PackageManifest,
  Position,
  Report,
  Rule,
  RuleContext,
  RuleOptions,
  Visitors,
} from "#/config/index.ts";
export { TAG } from "#/native/index.ts";
export {
  afterTitle,
  characterAt,
  codeTextOf,
  descendants,
  destinationOf,
  directoryOf,
  externalDestinationOf,
  headingOf,
  headingsOf,
  internalDestinationOf,
  isImageBlock,
  isPublished,
  joinPath,
  leadingBlocks,
  linksOf,
  localTargetOf,
  matchesAny,
  normalized,
  plainText,
  proseNodes,
  sectionLevel,
  sectionsOf,
  sentenceCount,
  skillNameFromPath,
  skillNamesIn,
  subHeadingsOf,
  titleOf,
} from "#/markdown.ts";
export type { Heading, Section } from "#/markdown.ts";
export { numberOption, stringListsOption, stringOption, stringsOption } from "#/options.ts";
export type { OptionKey } from "#/options.ts";
