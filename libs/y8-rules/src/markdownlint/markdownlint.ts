import { turnedByName, withOptions } from "#/preset.ts";
import type { Y8Settings } from "#/y8-types.ts";
import AGNIX_IDS from "#agnix-rule-ids" with { type: "json" };
import { native } from "#native";

import { MARKDOWNLINT_IDS } from "./markdownlint-ids.ts";

/** @hime5 y8-rules.markdownlint.plugin-name */
const MARKDOWNLINT = "markdownlint";

/** @hime5 y8-rules.markdownlint.agnix-name */
const AGNIX = "agnix";

const turnedOn = turnedByName("error");

const adjusted = withOptions(MARKDOWNLINT);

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
    ...turnedByName("off")(MARKDOWNLINT, ["MD013", "MD034", "MD060"]),
    ...adjusted("MD024", { siblings_only: true }),
    ...adjusted("MD026", { punctuation: ".,;:。，；：" }),
    ...adjusted("MD033", { allowed_elements: ["img"] }),
  },
});
