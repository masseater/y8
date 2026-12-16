export { recommended } from "./recommended.ts";
export type { RecommendedOptions } from "./recommended.ts";
export { NO_PATH, describeReference, referenceOf } from "./source-reference.ts";
export type { GithubReference, NpmReference, Reference } from "./source-reference.ts";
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
} from "./markdown.ts";
export type { Heading, Section } from "./markdown.ts";
export { numberOption, stringListsOption, stringOption, stringsOption } from "./options.ts";
export type { OptionKey } from "./options.ts";
export { bannedHeading, maxLines, noShouting, noTimeSensitive, titleRule } from "./shapes.ts";
export type { BannedHeading, MaxLines, TitleRule } from "./shapes.ts";
export { turned, whenGiven, withOptions } from "./preset.ts";
export type { RuleSet, Rules } from "./preset.ts";
