import type { Y8Config } from "#/config/index.ts";

import { documents } from "./documents-preset.ts";
import type { DocumentsOptions } from "./documents-preset.ts";
import { readme } from "./readme-preset.ts";

const markdownStyle = (): Y8Config => ({
  rules: {
    "markdownlint/MD013": "off",
    "markdownlint/MD033": ["error", { allowed_elements: ["img"] }],
    "markdownlint/MD034": "off",
    "markdownlint/MD060": "off",
    "markdownlint/MD024": ["error", { siblings_only: true }],
    "markdownlint/MD026": ["error", { punctuation: ".,;:。，；：" }],
  },
});

/** @hime5 y8.recommended.recommended-options */
export type RecommendedOptions = DocumentsOptions;

export const recommended = (options: RecommendedOptions = {}): Y8Config => ({
  extends: [markdownStyle(), documents(options), readme()],
});
