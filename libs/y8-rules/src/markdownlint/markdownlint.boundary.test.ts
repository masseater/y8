import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { loadNativePlugin } from "@r_masseater/vpa-lintframe/addon";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, Record as Rec, String as Str, pipe } from "effect";

import AGNIX_IDS from "#agnix-rule-ids" with { type: "json" };

import { markdownlint } from "./index.ts";
import { MARKDOWNLINT_IDS } from "./markdownlint-ids.ts";

type Finding = Effect.Success<ReturnType<typeof lintFiles>>[number];

/** @hime5 y8-rules.test.markdownlint.plugin-module */
const PLUGIN_MODULE = new URL("../../native/node/plugin.ts", import.meta.url).href;

const linesOf = (findings: readonly Finding[]): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ file, line, rule }) => `${file}:${String(line)} ${rule}`),
    Arr.sortBy(Str.Order),
  );

layer(nodeServices)("markdownlint", (it) => {
  it.effect("the rule ids written in TypeScript are the ones the addon has", () =>
    Effect.gen(function* ids() {
      const plugin = yield* loadNativePlugin(PLUGIN_MODULE);
      const named = pipe(Rec.keys(plugin.rules), Arr.sortBy(Str.Order));

      expect(named).toStrictEqual(pipe([...MARKDOWNLINT_IDS, ...AGNIX_IDS], Arr.sortBy(Str.Order)));
    }),
  );

  it.effect.each([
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

      expect(linesOf(found)).toStrictEqual(["a.md:4 markdownlint/MD001"]);
    }),
  );

  it.effect("a markdownlint rule takes its options and can be turned off", () =>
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
      expect(linesOf(line)).toStrictEqual(["a.md:3 markdownlint/MD013"]);
    }),
  );
});
