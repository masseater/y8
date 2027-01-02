import { MARKDOWN_EXTENSION } from "@r_masseater/glossary";
import { definePlugin } from "@r_masseater/y8";

import { turned } from "#/preset.ts";
import type { RuleSet } from "#/preset.ts";
import type { Y8Settings } from "#/y8-settings.ts";

import { readmeAgentSkills } from "./agent-skills.ts";
import { readmeSummary, readmeTitle, readmeUsage } from "./opening.ts";
import {
  readmeApiSection,
  readmeLength,
  readmeNoFeatureList,
  readmeNoInlineProjectDocs,
  readmeNoMigration,
  readmeNoRequirements,
  readmeNoToc,
} from "./sections.ts";
import { readmeNoUnshippedLinks } from "./unshipped-links.ts";

/** @hime5 y8-rules.readme.rule-set */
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

/** @hime5 y8-rules.readme.plugin */
const readmePlugin = definePlugin({ rules: README.rules });

export const readme = (): Y8Settings => ({
  plugins: { [README.plugin]: readmePlugin },
  rules: turned("off")(README),
  overrides: [{ files: [`**/README${MARKDOWN_EXTENSION}`], rules: turned("error")(README) }],
});
