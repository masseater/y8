import { addonTest, addonTasks } from "@r_masseater/msch/addon-tasks";
import { library } from "@r_masseater/msch/library";
import { defineConfig } from "vite-plus";

export default defineConfig({
  presets: { oracles: true },
  run: {
    tasks: {
      ...(await addonTasks({
        directory: import.meta.dirname,
        command: "build-addon",
        release: true,
      })),
      "record-markdownlint": { command: "node bin/record-markdownlint.ts", cache: false },
      test: addonTest(),
    },
  },
  pack: await library({ directory: import.meta.dirname }),
  test: {
    isolate: false,
    testTimeout: 600_000,
  },
});
