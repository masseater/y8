import { definePlugin } from "#/entities/rule/index.ts";
import {
  skillNameOptions,
  turned,
  whenGiven,
  withOptions,
} from "#/features/check-documents/lib/preset.ts";
import type { RuleSet, SkillNameOptions } from "#/features/check-documents/lib/preset.ts";
import { noShouting, noTimeSensitive } from "#/features/check-documents/lib/shapes.ts";
import { noSkillNames } from "#/features/check-documents/lib/skill-names.ts";
import type { Plugin, Y8Config } from "#/shared/config/index.ts";

import { codePathExists } from "./code-path-rules.ts";
import {
  skillDescriptionPerson,
  skillListFirst,
  skillNoSteps,
  skillNoWhenSection,
  skillPurposeFirst,
  skillTitle,
  skillUsecases,
} from "./skill-rules.ts";

const SKILL: RuleSet = {
  plugin: "skill-md",
  rules: {
    title: skillTitle,
    "purpose-first": skillPurposeFirst,
    usecases: skillUsecases,
    "list-first": skillListFirst,
    "description-person": skillDescriptionPerson,
    "no-when-section": skillNoWhenSection,
    "no-steps": skillNoSteps,
    "no-time-sensitive": noTimeSensitive,
    "no-skill-names": noSkillNames,
    "no-shouting": noShouting,
    "code-paths-exist": codePathExists,
  },
};

export const skillMdPlugin: Plugin = definePlugin({ rules: SKILL.rules });

export interface SkillMdOptions {
  readonly purpose?: readonly string[];
  readonly usecases?: readonly string[];
  readonly lists?: readonly string[];
  readonly skillNames?: SkillNameOptions;
}

const option = withOptions(SKILL.plugin);

export const skillMd = (options: SkillMdOptions = {}): Y8Config => ({
  plugins: { [SKILL.plugin]: skillMdPlugin },
  rules: turned("off")(SKILL),
  overrides: [
    {
      files: ["**/skills/*/**/*.md"],
      rules: { [`${SKILL.plugin}/no-time-sensitive`]: "error" },
    },
    {
      files: ["**/skills/*/SKILL.md"],
      rules: {
        ...turned("error")(SKILL),
        ...option("no-skill-names", skillNameOptions(options.skillNames ?? {})),
        ...option("code-paths-exist", { fromRoot: false }),
        ...whenGiven((headings) => option("purpose-first", { headings }))(options.purpose),
        ...whenGiven((headings) => option("usecases", { headings }))(options.usecases),
        ...whenGiven((lists) => option("list-first", { lists }))(options.lists),
      },
    },
  ],
});
