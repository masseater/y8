import { turned } from "#/check-documents/preset.ts";
import type { RuleSet } from "#/check-documents/preset.ts";
import type { Plugin, Y8Config } from "#/config/index.ts";
import { definePlugin } from "#/rule/index.ts";

import {
  readmeAgentSkills,
  readmeApiSection,
  readmeLength,
  readmeNoFeatureList,
  readmeNoInlineProjectDocs,
  readmeNoMigration,
  readmeNoRequirements,
  readmeNoToc,
  readmeNoUnshippedLinks,
  readmeSummary,
  readmeTitle,
  readmeUsage,
} from "./readme-rules.ts";

/** @hime5 y8.readme-preset.readme Rules for the structure of a README, such as its title, summary and usage sections. */
const README: RuleSet = {
  plugin: "readme",
  rules: {
    title: readmeTitle,
    summary: readmeSummary,
    usage: readmeUsage,
    "agent-skills": readmeAgentSkills,
    "api-section": readmeApiSection,
    length: readmeLength,
    "no-toc": readmeNoToc,
    "no-feature-list": readmeNoFeatureList,
    "no-requirements": readmeNoRequirements,
    "no-migration": readmeNoMigration,
    "no-inline-project-docs": readmeNoInlineProjectDocs,
    "no-unshipped-links": readmeNoUnshippedLinks,
  },
};

/** @hime5 y8.readme-preset.readme-plugin Plugin exposing the README rules so configs can turn them on under their own prefix. */
export const readmePlugin: Plugin = definePlugin({ rules: README.rules });

export const readme = (): Y8Config => ({
  plugins: { [README.plugin]: readmePlugin },
  rules: turned("off")(README),
  overrides: [{ files: ["**/README.md"], rules: turned("error")(README) }],
});
