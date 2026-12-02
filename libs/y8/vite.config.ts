import { addonTasks } from "@masseater.dev/lint-host/vite";
import { otlp } from "@r_masseater/masseater-utils/vitest-otlp";
import { DERIVATION_READS, cargoInputs } from "@r_masseater/msch/cargo-inputs";
import { library } from "@r_masseater/msch/library";
import { LOCKED } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

const CARGO_INPUTS = await cargoInputs({ directory: import.meta.dirname });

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
      ...addonTasks({
        command: "node bin/build-native.ts",
        crate: "y8",
        release: true,
        inputs: CARGO_INPUTS,
        locked: [...LOCKED.input, ...DERIVATION_READS],
        untrackedEnv: DOWNLOAD_ENV,
      }),
    },
  },
  pack: await library({ directory: import.meta.dirname }),
  plugins: [otlp()],
  test: {
    include: ["src/**/*.test.ts"],
    testTimeout: 60_000,
  },
});
