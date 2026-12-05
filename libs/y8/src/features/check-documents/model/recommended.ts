import { agnix } from "#/entities/rule/index.ts";
import type { Y8Config } from "#/shared/config/index.ts";

import { agentsMd } from "./agents-md-preset.ts";
import type { AgentsMdOptions } from "./agents-md-preset.ts";
import { documents } from "./documents-preset.ts";
import type { DocumentsOptions } from "./documents-preset.ts";
import { readme } from "./readme-preset.ts";
import { skillMd } from "./skill-md-preset.ts";
import type { SkillMdOptions } from "./skill-md-preset.ts";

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

const agentConfig = (): Y8Config => ({ plugins: { agnix }, rules: { "agnix/REF-002": "off" } });

export interface RecommendedOptions extends DocumentsOptions {
  readonly agents?: AgentsMdOptions;
  readonly skills?: SkillMdOptions;
}

export const recommended = (options: RecommendedOptions = {}): Y8Config => ({
  extends: [
    markdownStyle(),
    documents(options),
    readme(),
    agentsMd(options.agents),
    skillMd(options.skills),
    agentConfig(),
  ],
});
