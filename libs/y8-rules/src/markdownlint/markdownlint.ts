import { turnedByName } from "#/preset.ts";
import type { Y8Settings } from "#/y8-settings.ts";
import AGNIX_IDS from "#agnix-rule-ids" with { type: "json" };
import { native } from "#native";

import { MARKDOWNLINT_IDS } from "./markdownlint-ids.ts";

/** @hime5 y8-rules.markdownlint.plugin-name */
const MARKDOWNLINT = "markdownlint";

/** @hime5 y8-rules.markdownlint.agnix-name */
const AGNIX = "agnix";

const turnedOn = turnedByName("error");

export const markdownlint = (): Y8Settings => ({
  plugins: { [MARKDOWNLINT]: native },
  rules: turnedOn(MARKDOWNLINT, MARKDOWNLINT_IDS),
});

export const agnix = (): Y8Settings => ({
  plugins: { [AGNIX]: native },
  rules: turnedOn(AGNIX, AGNIX_IDS),
});

export const markdownStyle = (): Y8Settings => ({
  rules: {
    [`${MARKDOWNLINT}/MD013`]: "off",
    [`${MARKDOWNLINT}/MD024`]: ["error", { siblings_only: true }],
    [`${MARKDOWNLINT}/MD033`]: ["error", { allowed_elements: ["img"] }],
  },
});
