import { definePlugin } from "@r_masseater/y8";

import { turned, whenGiven, withOptions } from "#/preset.ts";
import type { RuleSet } from "#/preset.ts";
import type { Y8Settings } from "#/y8-types.ts";

import { linkForwardSlash, linkTargetExists, sourceReference } from "./links.ts";
import { noEmail } from "./no-email.ts";
import { noLocalPath } from "./no-local-path.ts";
import { noPlaceholder } from "./no-placeholder.ts";

/** @hime5 y8-rules.documents.rule-set */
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

/** @hime5 y8-rules.documents.plugin */
const documentsPlugin = definePlugin({ rules: DOCUMENTS.rules });

/** @hime5 y8-rules.documents.options */
interface DocumentsOptions {
  readonly emails?: readonly string[];
}

export const documents = (options: DocumentsOptions = {}): Y8Settings => ({
  plugins: { [DOCUMENTS.plugin]: documentsPlugin },
  rules: {
    ...turned("error")(DOCUMENTS),
    ...whenGiven((allow) => withOptions(DOCUMENTS.plugin)("no-email", { allow }))(options.emails),
  },
});
