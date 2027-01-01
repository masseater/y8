import type { y8 as tool } from "./linter.ts";

type Y8Settings = ReturnType<typeof tool>["settings"]["Type"];

declare module "vite" {
  interface UserConfig {
    readonly y8?: Y8Settings;
  }
}

export { y8, defineRule, definePlugin, nativePlugin } from "./linter.ts";
export {
  destinationOf,
  directoryOf,
  externalDestinationOf,
  internalDestinationOf,
  joinPath,
  linksIn,
  linksOf,
  localTargetOf,
  normalized,
} from "#/links/index.ts";
export { descendants, tag } from "#/native/index.ts";
export { numberOption, stringListsOption, stringOption, stringsOption } from "#/options.ts";
export {
  afterTitle,
  headingOf,
  headingsOf,
  isImageBlock,
  leadingBlocks,
  matchesAny,
  sectionLevel,
  sectionsOf,
  subHeadingsOf,
  titleOf,
} from "#/outline/index.ts";
export { isPublished, skillNameFromPath, skillNamesIn } from "#/packages/index.ts";
export { characterAt, codeTextOf, plainText, proseNodes, sentenceCount } from "#/prose/index.ts";
