import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, ManagedRuntime } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { documents } from "./index.ts";

/** @hime5 y8-rules.test.documents.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

type Settings = ReturnType<typeof y8>["settings"]["Type"];

type Texts = Effect.Effect<
  readonly string[],
  Effect.Error<ReturnType<typeof lintFiles>>,
  Effect.Services<ReturnType<typeof lintFiles>>
>;

const messagesIn = (text: string, settings: Settings = documents()): Texts =>
  lintFiles(y8(), { files: { "a.md": `# A\n\n${text}\n` }, settings }).pipe(
    Effect.map(Arr.map(({ rule, message }) => `${rule} ${message}`)),
  );

/** @hime5 y8-rules.test.documents.local-path */
const LOCAL_PATH =
  "docs/no-local-path Absolute path from a personal machine; use a path relative to the repository";

test.each([
  "**/home/alice/x**",
  "Run _/home/alice/x_ now.",
  "日本語 **/home/al_ice/x**",
  String.raw`**C:\Users\alice**`,
  "|/home/alice/x|",
  "a;/home/alice/x",
  "{/home/alice/x}",
  "（**/home/alice/x**）",
])("a home path is reported after the mark that opens it: %s", (text) =>
  Effect.gen(function* opened() {
    const found = yield* messagesIn(text);

    expect(found).toStrictEqual([LOCAL_PATH]);
  }).pipe(services.runPromise),
);

test.each([
  "app/[locale]/home/components/x.tsx",
  "app/(site)/home/a/b",
  "src/**/home/a/b",
  "src/**/home/a/**",
  "src/*/home/a/*.ts",
  "`**/home/a/b`",
  "`src/**/home/a/b` and `lib/**/home/a/b`",
  "**https://example.com/home/alice/x**",
])("a home directory inside a repository path or a URL is not reported: %s", (text) =>
  Effect.gen(function* inside() {
    const found = yield* messagesIn(text);

    expect(found).toStrictEqual([]);
  }).pipe(services.runPromise),
);
