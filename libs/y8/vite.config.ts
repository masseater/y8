import { addonTasks, addonTest } from "@masseater.dev/lint-host/vite";
import { otlp } from "@r_masseater/masseater-utils/vitest-otlp";
import { DERIVATION_READS, cargoInputs } from "@r_masseater/msch/cargo-inputs";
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
      cargo: {
        command:
          "cargo fmt -p y8-core -p y8-node --check && cargo clippy -p y8-core -p y8-node --all-targets --locked -- -D warnings",
        cache: { input: [...CARGO_INPUTS], output: [], untrackedEnv: DOWNLOAD_ENV },
      },
      ...addonTasks({
        command: "node bin/build-native.ts",
        cargoTest: "cargo test -p y8-core --release --locked",
        inputs: CARGO_INPUTS,
        locked: [...LOCKED.input, ...DERIVATION_READS],
        untrackedEnv: DOWNLOAD_ENV,
      }),
      test: addonTest([...LOCKED.input, ...DERIVATION_READS]),
    },
  },
  pack: {
    entry: {
      index: "src/app/index.ts",
      cli: "bin/y8.ts",
      vite: "src/app/vite.ts",
      kuromojin: "src/app/kuromojin.ts",
      presets: "src/app/presets.ts",
    },
    platform: "node",
    sourcemap: true,
    deps: { alwaysBundle: ["@masseater.dev/lint-host"] },
    dts: { generator: "tsgo" },
    publint: { strict: true },
  },
  plugins: [otlp()],
  test: {
    include: ["src/**/*.test.ts"],
    testTimeout: 60_000,
  },
});
