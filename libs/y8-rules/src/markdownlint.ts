import type { defineLinter } from "@r_masseater/vpa-lintframe";
import type { y8 } from "@r_masseater/y8";
import { Array as Arr, Record as Rec, pipe } from "effect";

import { native } from "#native";

import AGNIX_IDS from "./agnix-ids.json" with { type: "json" };
import { MARKDOWNLINT_IDS } from "./markdownlint-ids.ts";

type RuleEntry = NonNullable<
  Parameters<ReturnType<typeof defineLinter>["check"]>[0]["settings"]["rules"]
>[string];

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

/** @hime5 y8-rules.markdownlint.plugin-name */
const MARKDOWNLINT = "markdownlint";

/** @hime5 y8-rules.markdownlint.agnix-name */
const AGNIX = "agnix";

const turnedOn = (plugin: string, ids: readonly string[]): Readonly<Record<string, RuleEntry>> =>
  pipe(
    ids,
    Arr.map((id): readonly [string, RuleEntry] => [`${plugin}/${id}`, "error"]),
    Rec.fromEntries,
  );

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
    "markdownlint/MD013": "off",
    "markdownlint/MD033": ["error", { allowed_elements: ["img"] }],
    "markdownlint/MD034": "off",
    "markdownlint/MD060": "off",
    "markdownlint/MD024": ["error", { siblings_only: true }],
    "markdownlint/MD026": ["error", { punctuation: ".,;:。，；：" }],
  },
});
