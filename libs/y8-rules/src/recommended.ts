import type { y8 } from "@r_masseater/y8";

import { documents } from "./documents-preset.ts";
import type { DocumentsOptions } from "./documents-preset.ts";
import { markdownStyle, markdownlint } from "./markdownlint.ts";
import { readme } from "./readme-preset.ts";

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

/** @hime5 y8-rules.recommended.recommended-options */
export type RecommendedOptions = DocumentsOptions;

export const recommended = (options: RecommendedOptions = {}): Y8Settings => ({
  extends: [markdownlint(), markdownStyle(), documents(options), readme()],
});
