import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { mergeOutcomes } from "@r_masseater/vpa";
import { loadNativePlugin } from "@r_masseater/vpa-lintframe/addon";
import { lintFiles, testRepository } from "@r_masseater/y8/testing";
import {
  Array as Arr,
  Effect,
  ManagedRuntime,
  Option,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import AGNIX_IDS from "./agnix-ids.json" with { type: "json" };
import { agnix, markdownlint } from "./index.ts";
import { MARKDOWNLINT_IDS } from "./markdownlint-ids.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/** @hime5 y8-rules.test.markdownlint.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 y8-rules.test.markdownlint.plugin-module */
const PLUGIN_MODULE = new URL("../native/node/plugin.ts", import.meta.url).href;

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

test("a markdownlint rule reports with its position and obeys a markdownlint comment", () =>
  Effect.gen(function* markdownlintRule() {
    const text = "# A\n\n### C\n\n<!-- markdownlint-disable-next-line MD001 -->\n### D\n";
    const found = yield* lintFiles({ "a.md": text }, markdownlint());

    expect(idsOf(found)).toStrictEqual(["a.md:3 markdownlint/MD001"]);
  }).pipe(services.runPromise));

test("a markdownlint rule takes its options and can be turned off", () =>
  Effect.gen(function* options() {
    const text = "# A\n\n### C\n";
    const off = yield* lintFiles(
      { "a.md": text },
      { extends: [markdownlint()], rules: { "markdownlint/MD001": "off" } },
    );
    const line = yield* lintFiles(
      { "a.md": "# A\n\nfour words are here\n" },
      {
        extends: [markdownlint()],
        rules: { "markdownlint/MD013": ["error", { line_length: 10 }] },
      },
    );

    expect(off).toStrictEqual([]);
    expect(idsOf(line)).toStrictEqual(["a.md:3 markdownlint/MD013"]);
  }).pipe(services.runPromise));

test("a y8 comment stops a markdownlint rule by its id", () =>
  Effect.gen(function* comment() {
    const text = "# A\n\n<!-- y8-disable-next-line markdownlint/MD001 -->\n### C\n";
    const found = yield* lintFiles({ "a.md": text }, markdownlint());

    expect(found).toStrictEqual([]);
  }).pipe(services.runPromise));

test.each([
  { comment: "markdownlint-disable-file MD041", found: [] },
  { comment: "y8-disable-file MD041", found: ["a.md:1 markdownlint/MD041"] },
])("only a markdownlint comment is read the way markdownlint reads it: $comment", (given) =>
  Effect.gen(function* fileComment() {
    const text = `Plain text with no title.\n\n<!-- ${given.comment} -->\n`;
    const found = yield* lintFiles({ "a.md": text }, markdownlint());

    expect(idsOf(found)).toStrictEqual(given.found);
  }).pipe(services.runPromise),
);

test.each([
  {
    name: "a link target that appears",
    files: { "AGENTS.md": "# A\n\n[guide](guide.md)\n" },
    changed: { "guide.md": "# Guide\n" },
    before: ["AGENTS.md:3 agnix/REF-002"],
    after: [],
  },
  {
    name: "a manifest that makes a document a skill",
    files: { "custom/one.md": "---\nname: one\n---\n\n# One\n" },
    changed: { "package.json": `{ "keywords": ["pi-package"], "pi": { "skills": ["custom"] } }` },
    before: [],
    after: ["custom/one.md:2 agnix/AS-003"],
  },
])("agnix follows the other files from one check to the next: $name", (given) =>
  Effect.gen(function* following() {
    const { write, lint } = yield* testRepository(given.files);
    const before = yield* lint(agnix());
    yield* write(given.changed);
    const after = yield* lint(agnix());

    expect(idsOf(before)).toStrictEqual(given.before);
    expect(idsOf(after)).toStrictEqual(given.after);
  }).pipe(Effect.scoped, services.runPromise),
);

test("agnix reports agent files and its rules can be turned off by id", () =>
  Effect.gen(function* agents() {
    const files = {
      "skills/demo/SKILL.md": "---\nname: Demo\ndescription: I help you.\n---\n\n# demo\n",
    };
    const all = yield* lintFiles(files, agnix());
    const id = pipe(
      Arr.head(all),
      Option.map((finding) => finding.rule),
      Option.getOrElse(() => ""),
    );
    const without = yield* lintFiles(files, { extends: [agnix()], rules: { [id]: "off" } });

    expect(id).not.toBe("");
    expect(
      pipe(
        without,
        Arr.filter((finding) => finding.rule === id),
      ),
    ).toStrictEqual([]);
  }).pipe(services.runPromise));
