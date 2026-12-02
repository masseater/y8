import { otlp } from "@r_masseater/masseater-utils/vitest-otlp";
import { ADDON_TEST, addonTasks } from "@r_masseater/msch/addon-tasks";
import { library } from "@r_masseater/msch/library";
import { defineConfig } from "vite-plus";

const DOWNLOAD_ENV = [
  "HTTPS_PROXY",
  "https_proxy",
  "NO_PROXY",
  "no_proxy",
  "SSL_CERT_FILE",
  "LINDERA_BUILD_DICTIONARY_CACHE_DIR",
  "LINDERA_BUILD_DICTIONARY_FROM_SOURCE",
];

export default defineConfig({
  run: {
    tasks: {
      verify: { command: [], dependsOn: ["cargo", "build"] },
      ...(await addonTasks({
        directory: import.meta.dirname,
        command: "node bin/build-native.ts",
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
    include: ["src/**/*.test.ts"],
    testTimeout: 60_000,
  },
});
