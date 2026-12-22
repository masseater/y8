import type { y8 as tool } from "./linter.ts";

type Y8Settings = ReturnType<typeof tool>["settings"]["Type"];

declare module "vite" {
  interface UserConfig {
    readonly y8?: Y8Settings;
  }
}

export { y8, checkRepository, defineRule, definePlugin, nativePlugin } from "./linter.ts";
export { linksIn } from "#/run-rules/index.ts";
export { tag } from "#/native/index.ts";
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
export { numberOption, stringListsOption, stringOption, stringsOption } from "#/options.ts";
