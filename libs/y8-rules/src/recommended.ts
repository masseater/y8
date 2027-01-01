import { markdownStyle, markdownlint } from "#/markdownlint/index.ts";

import { documents } from "./documents-preset.ts";
import type { DocumentsOptions } from "./documents-preset.ts";
import { readme } from "./readme-preset.ts";
import type { Y8Settings } from "./y8-types.ts";

/** @hime5 y8-rules.recommended.recommended-options */
export type RecommendedOptions = DocumentsOptions;

export const recommended = (options: RecommendedOptions = {}): Y8Settings => ({
  extends: [markdownlint(), markdownStyle(), documents(options), readme()],
});
