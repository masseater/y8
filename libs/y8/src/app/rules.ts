export { definePlugin, defineRule } from "#/entities/rule/index.ts";
export {
  SKILL_FILE,
  afterTitle,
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
  skillNamesIn,
  subHeadingsOf,
  titleOf,
} from "#/features/check-documents/index.ts";
export type { Heading, Section } from "#/features/check-documents/index.ts";
export {
  numberOption,
  stringListsOption,
  stringOption,
  stringsOption,
} from "#/features/check-documents/index.ts";
export type { OptionKey } from "#/features/check-documents/index.ts";
export {
  bannedHeading,
  maxLines,
  noShouting,
  noTimeSensitive,
  titleRule,
} from "#/features/check-documents/index.ts";
export type { BannedHeading, MaxLines, TitleRule } from "#/features/check-documents/index.ts";
export { turned, whenGiven, withOptions } from "#/features/check-documents/index.ts";
export type { RuleSet, Rules } from "#/features/check-documents/index.ts";
export { agnix } from "#/entities/rule/index.ts";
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
} from "#/shared/config/index.ts";
