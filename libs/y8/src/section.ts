import { pathspecsOf, sectionOf } from "@masseater.dev/lint-host";

import type { Y8Config } from "#/config/index.ts";
import { flattenConfig } from "#/rule/index.ts";

export const y8Section = sectionOf<Y8Config>({
  name: "y8",
  prepare: flattenConfig,
  fallback: {},
});

export const markdownPathspecs = pathspecsOf({ defaults: ["*.md"] });
