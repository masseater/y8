import type { Y8Settings } from "@r_masseater/y8";

import { documents } from "./documents-preset.ts";
import type { DocumentsOptions } from "./documents-preset.ts";
import { markdownStyle, markdownlint } from "./markdownlint.ts";
import { readme } from "./readme-preset.ts";

/** @hime5 y8-rules.recommended.recommended-options */
export type RecommendedOptions = DocumentsOptions;

export const recommended = (options: RecommendedOptions = {}): Y8Settings => ({
  extends: [markdownlint(), markdownStyle(), documents(options), readme()],
});
