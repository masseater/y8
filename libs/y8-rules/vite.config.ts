import { DEPENDENCY_SECTION, SCRIPT_EXTENSIONS, TEST_FILE_MARKER } from "@r_masseater/glossary";
import { addonTest, addonTasks } from "@r_masseater/msch/addon-tasks";
import { library } from "@r_masseater/msch/library";
import { Array as Arr, pipe } from "effect";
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
        release: true,
        untrackedEnv: DOWNLOAD_ENV,
      })),
      "record-markdownlint": { command: "node bin/record-markdownlint.ts", cache: false },
      test: {
        ...addonTest(),
        dependsOn: [
          ...addonTest().dependsOn,
          { task: "native", from: [DEPENDENCY_SECTION.devDependencies] },
        ],
      },
    },
  },
  pack: await library({ directory: import.meta.dirname }),
  test: {
    isolate: false,
    include: pipe(
      SCRIPT_EXTENSIONS,
      Arr.map((extension) => `src/**/*${TEST_FILE_MARKER}${extension}`),
    ),
    testTimeout: 600_000,
  },
});
