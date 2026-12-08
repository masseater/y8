import { turned, whenGiven, withOptions } from "#/check-documents/preset.ts";
import type { RuleSet } from "#/check-documents/preset.ts";
import type { Plugin, Y8Config } from "#/config/index.ts";
import { definePlugin } from "#/rule/index.ts";

import {
  linkForwardSlash,
  linkTargetExists,
  noEmail,
  noLocalPath,
  noPlaceholder,
  sourceReference,
} from "./general-rules.ts";

/** @hime5 y8.documents-preset.documents Rules checking links, source references and email addresses in every Markdown document. */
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

/** @hime5 y8.documents-preset.documents-plugin Plugin exposing the document rules so configs can turn them on under their own prefix. */
export const documentsPlugin: Plugin = definePlugin({ rules: DOCUMENTS.rules });

export interface DocumentsOptions {
  readonly emails?: readonly string[];
}

export const documents = (options: DocumentsOptions = {}): Y8Config => ({
  plugins: { [DOCUMENTS.plugin]: documentsPlugin },
  rules: {
    ...turned("error")(DOCUMENTS),
    ...whenGiven((allow) => withOptions(DOCUMENTS.plugin)("no-email", { allow }))(options.emails),
  },
});
