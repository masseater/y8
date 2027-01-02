import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  presets: { oracles: true },
  run: {
    tasks: {
      build: { command: "vp pack", cache: lockedCache() },
      test: { command: "vp test run", dependsOn: ["build"], cache: lockedCache() },
    },
  },
  pack: await library({ directory: import.meta.dirname }),
  test: {
    isolate: false,
    testTimeout: 600_000,
  },
});
