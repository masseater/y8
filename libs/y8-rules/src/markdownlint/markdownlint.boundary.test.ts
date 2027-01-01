import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { mergeOutcomes } from "@r_masseater/vpa";
import { loadNativePlugin } from "@r_masseater/vpa-lintframe/addon";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, ManagedRuntime, Record as Rec, String as Str, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import AGNIX_IDS from "#agnix-rule-ids" with { type: "json" };

import { markdownlint } from "./index.ts";
import { MARKDOWNLINT_IDS } from "./markdownlint-ids.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/** @hime5 y8-rules.test.markdownlint.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 y8-rules.test.markdownlint.plugin-module */
const PLUGIN_MODULE = new URL("../../native/node/plugin.ts", import.meta.url).href;

const idsOf = (findings: readonly Finding[]): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ file, line, rule }) => `${file}:${String(line)} ${rule}`),
    Arr.sortBy(Str.Order),
  );

test("the rule ids written in TypeScript are the ones the addon has", () =>
  Effect.gen(function* ids() {
    const plugin = yield* loadNativePlugin(PLUGIN_MODULE);
    const named = pipe(Rec.keys(plugin.rules), Arr.sortBy(Str.Order));

    expect(named).toStrictEqual(pipe([...MARKDOWNLINT_IDS, ...AGNIX_IDS], Arr.sortBy(Str.Order)));
  }).pipe(services.runPromise));

test.each([
  "<!-- markdownlint-disable -->",
  "<!-- markdownlint-disable MD001 -->",
  "<!-- markdownlint-disable-file MD001 -->",
  "<!-- markdownlint-disable-next-line MD001 -->",
  `<!-- markdownlint-configure-file { "MD001": false } -->`,
  "<!-- y8-disable-next-line markdownlint/MD001 -->",
])("no comment in a document stops a markdownlint rule: %s", (comment) =>
  Effect.gen(function* comments() {
    const text = `# A\n\n${comment}\n### C\n`;
    const found = yield* lintFiles(y8(), { files: { "a.md": text }, settings: markdownlint() });

    expect(idsOf(found)).toStrictEqual(["a.md:4 markdownlint/MD001"]);
  }).pipe(services.runPromise),
);

test("a markdownlint rule takes its options and can be turned off", () =>
  Effect.gen(function* options() {
    const text = "# A\n\n### C\n";
    const off = yield* lintFiles(y8(), {
      files: { "a.md": text },
      settings: { extends: [markdownlint()], rules: { "markdownlint/MD001": "off" } },
    });
    const line = yield* lintFiles(y8(), {
      files: { "a.md": "# A\n\nfour words are here\n" },
      settings: {
        extends: [markdownlint()],
        rules: { "markdownlint/MD013": ["error", { line_length: 10 }] },
      },
    });

    expect(off).toStrictEqual([]);
    expect(idsOf(line)).toStrictEqual(["a.md:3 markdownlint/MD013"]);
  }).pipe(services.runPromise));
