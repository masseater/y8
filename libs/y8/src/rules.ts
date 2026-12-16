export { definePlugin, defineRule } from "#/rule/index.ts";
export {
  afterTitle,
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
} from "#/check-documents/index.ts";
export type { Heading, Section } from "#/check-documents/index.ts";
export {
  numberOption,
  stringListsOption,
  stringOption,
  stringsOption,
} from "#/check-documents/index.ts";
export type { OptionKey } from "#/check-documents/index.ts";
export {
  bannedHeading,
  maxLines,
  noShouting,
  noTimeSensitive,
  titleRule,
} from "#/check-documents/index.ts";
export type { BannedHeading, MaxLines, TitleRule } from "#/check-documents/index.ts";
export { turned, whenGiven, withOptions } from "#/check-documents/index.ts";
export type { RuleSet, Rules } from "#/check-documents/index.ts";
export { agnix } from "#/rule/index.ts";
export type {
  Frontmatter,
  MarkdownNode,
  PackageManifest,
  Plugin,
  Position,
  Report,
  Rule,
  RuleContext,
  RuleEntry,
  RuleOptions,
  Severity,
  Visitors,
  Y8Config,
} from "#/config/index.ts";
