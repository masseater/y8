import type { Y8Config } from "#/config/index.ts";

declare module "vite" {
  /** Adds the y8 linter settings to the Vite config so they can live in vite.config.ts. */
  interface UserConfig {
    readonly y8?: Y8Config;
  }
}

export type { Y8Config } from "#/config/index.ts";
