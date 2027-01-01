export { recommended } from "./recommended.ts";
export { documents } from "./documents-preset.ts";
export { readme } from "#/readme/index.ts";
export { agnix, markdownStyle, markdownlint } from "#/markdownlint/index.ts";
export {
  bannedHeading,
  maxLines,
  noShouting,
  noTimeSensitive,
  titleRule,
} from "#/rule-builders/index.ts";
export { describeReference, referenceOf } from "#/source-reference/index.ts";
export { turned, whenGiven, withOptions } from "./preset.ts";
