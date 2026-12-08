import { pathspecsOf, sectionOf } from "@r_masseater/lint-host";

import type { Y8Config } from "#/config/index.ts";
import { flattenConfig } from "#/rule/index.ts";

/** Reads the y8 block of a vite config into a flat config, or an empty one when it is missing. */
export const y8Section = sectionOf<Y8Config>({
  name: "y8",
  prepare: flattenConfig,
  fallback: {},
});

/** Files y8 lints when none are given: every Markdown file. */
export const markdownPathspecs = pathspecsOf({ defaults: ["*.md"] });
