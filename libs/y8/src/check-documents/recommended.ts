import type { Y8Config } from "#/config/index.ts";

import { documents } from "./documents-preset.ts";
import type { DocumentsOptions } from "./documents-preset.ts";
import { readme } from "./readme-preset.ts";

/**
 * Markdownlint settings the preset relaxes or tightens, such as allowing long lines and only img as
 * inline HTML.
 */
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

/** Options accepted by the recommended documents preset. */
export type RecommendedOptions = DocumentsOptions;

/** Preset that combines the Markdown style, the documents checks and the README checks. */
export const recommended = (options: RecommendedOptions = {}): Y8Config => ({
  extends: [markdownStyle(), documents(options), readme()],
});
