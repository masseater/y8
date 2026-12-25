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
export { directoryOf, joinPath, normalized } from "./paths.ts";
export {
  afterTitle,
  characterAt,
  codeTextOf,
  descendants,
  destinationOf,
  externalDestinationOf,
  headingOf,
  headingsOf,
  internalDestinationOf,
  isImageBlock,
  isPublished,
  leadingBlocks,
  linksOf,
  localTargetOf,
  matchesAny,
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
