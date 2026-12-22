import { definePlugin } from "@r_masseater/y8";
import type { y8 } from "@r_masseater/y8";

import { turned } from "./preset.ts";
import type { RuleSet } from "./preset.ts";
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

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

/** @hime5 y8-rules.readme-preset.readme */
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

/** @hime5 y8-rules.readme-preset.readme-plugin */
const readmePlugin = definePlugin({ rules: README.rules });

export const readme = (): Y8Settings => ({
  plugins: { [README.plugin]: readmePlugin },
  rules: turned("off")(README),
  overrides: [{ files: ["**/README.md"], rules: turned("error")(README) }],
});
