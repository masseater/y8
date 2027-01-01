import { addonTest, addonTasks } from "@r_masseater/msch/addon-tasks";
import { library } from "@r_masseater/msch/library";
import { defineConfig } from "vite-plus";

/** @hime5 y8-rules.vite-config.download-env */
const DOWNLOAD_ENV = ["HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy", "SSL_CERT_FILE"];

export default defineConfig({
  msch: { oracles: true },
  run: {
    tasks: {
      verify: { command: [], dependsOn: ["build"] },
      ...(await addonTasks({
        directory: import.meta.dirname,
        command: "build-addon",
        crate: "y8-rules",
        release: true,
        untrackedEnv: DOWNLOAD_ENV,
      })),
      "record-markdownlint": { command: "node bin/record-markdownlint.ts", cache: false },
      test: {
        ...addonTest(),
        dependsOn: [...addonTest().dependsOn, { task: "native", from: ["devDependencies"] }],
      },
    },
  },
  pack: await library({ directory: import.meta.dirname }),
  test: {
    isolate: false,
    include: ["src/**/*.test.ts"],
    testTimeout: 600_000,
  },
});
