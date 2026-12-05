export { recommended } from "./model/recommended.ts";
export type { RecommendedOptions } from "./model/recommended.ts";
export { NO_PATH, describeReference, referenceOf } from "./lib/source-reference.ts";
export type { GithubReference, NpmReference, Reference } from "./lib/source-reference.ts";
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
} from "./lib/markdown.ts";
export type { Heading, Section } from "./lib/markdown.ts";
export { numberOption, stringListsOption, stringOption, stringsOption } from "./lib/options.ts";
export type { OptionKey } from "./lib/options.ts";
export { bannedHeading, maxLines, noShouting, noTimeSensitive, titleRule } from "./lib/shapes.ts";
export type { BannedHeading, MaxLines, TitleRule } from "./lib/shapes.ts";
export { turned, whenGiven, withOptions } from "./lib/preset.ts";
export type { RuleSet, Rules } from "./lib/preset.ts";
