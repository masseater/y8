import { ADDON_TEST, addonTasks } from "@r_masseater/msch/addon-tasks";
import { library } from "@r_masseater/msch/library";
import { otlp } from "@r_masseater/workers-otel/vitest-otlp";
import { defineConfig } from "vite-plus";

/**
 * Proxy and certificate variables the addon build reads to download, kept out of the task cache
 * key.
 * @hime5 y8.vite-config.download-env
 */
const DOWNLOAD_ENV = ["HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy", "SSL_CERT_FILE"];

export default defineConfig({
  run: {
    tasks: {
      verify: { command: [], dependsOn: ["build"] },
      ...(await addonTasks({
        directory: import.meta.dirname,
        command: "build-addon",
        crate: "y8",
        release: true,
        untrackedEnv: DOWNLOAD_ENV,
      })),
      test: ADDON_TEST,
    },
  },
  pack: await library({ directory: import.meta.dirname }),
  plugins: [otlp()],
  test: {
    isolate: false,
    include: ["src/**/*.test.ts"],
    testTimeout: 60_000,
  },
});
