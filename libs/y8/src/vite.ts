import type { Y8Config } from "#/config/index.ts";

declare module "vite" {
  interface UserConfig {
    readonly y8?: Y8Config;
  }
}

export type { Y8Config } from "#/config/index.ts";
