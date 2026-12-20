import { definePlugin } from "@r_masseater/y8";
import type { Y8Settings } from "@r_masseater/y8";

import {
  linkForwardSlash,
  linkTargetExists,
  noEmail,
  noLocalPath,
  noPlaceholder,
  sourceReference,
} from "./general-rules.ts";
import { turned, whenGiven, withOptions } from "./preset.ts";
import type { RuleSet } from "./preset.ts";

/** @hime5 y8-rules.documents-preset.documents */
const DOCUMENTS: RuleSet = {
  plugin: "docs",
  rules: {
    "link-target-exists": linkTargetExists,
    "link-forward-slash": linkForwardSlash,
    "source-reference": sourceReference,
    "no-local-path": noLocalPath,
    "no-email": noEmail,
    "no-placeholder": noPlaceholder,
  },
};

/** @hime5 y8-rules.documents-preset.documents-plugin */
const documentsPlugin = definePlugin({ rules: DOCUMENTS.rules });

/** @hime5 y8-rules.documents-preset.documents-options */
export interface DocumentsOptions {
  readonly emails?: readonly string[];
}

export const documents = (options: DocumentsOptions = {}): Y8Settings => ({
  plugins: { [DOCUMENTS.plugin]: documentsPlugin },
  rules: {
    ...turned("error")(DOCUMENTS),
    ...whenGiven((allow) => withOptions(DOCUMENTS.plugin)("no-email", { allow }))(options.emails),
  },
});
