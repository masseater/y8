import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, ManagedRuntime, Option, String as Str, pipe } from "effect";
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

const emailFinding = (email: string): string =>
  `docs/no-email Email address ${email}; refer to the person another way`;

test.each([
  "![l](https://example.com/logo@2x.png)",
  "<https://example.com/LOGO@2X.PNG>",
  "`pnpm add react@next.js`",
])("a file name with an at sign is not an email address: %s", (text) =>
  Effect.gen(function* fileName() {
    const found = yield* messagesIn(text);

    expect(found).toStrictEqual([]);
  }).pipe(services.runPromise),
);

test.each([
  { text: "Ask alice@example.sh.", email: "alice@example.sh" },
  { text: "[a](https://example.com/?email=alice@example.com)", email: "alice@example.com" },
  { text: "[a](mailto:alice@example.com)", email: "alice@example.com" },
])("an email address is reported wherever it is written: $text", ({ text, email }) =>
  Effect.gen(function* address() {
    const found = yield* messagesIn(text);

    expect(found).toStrictEqual([emailFinding(email)]);
  }).pipe(services.runPromise),
);

test("the emails option replaces the allowed addresses, in any letter case", () =>
  Effect.gen(function* allowed() {
    const found = yield* messagesIn(
      "Foo@Bar.com foo@bar.com git@github.com",
      documents({ emails: ["Foo@Bar.com"] }),
    );

    expect(found).toStrictEqual([emailFinding("git@github.com")]);
  }).pipe(services.runPromise));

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

const corrected = (
  text: string,
): Effect.Effect<
  readonly string[],
  Effect.Error<ReturnType<typeof lintFiles>>,
  Effect.Services<ReturnType<typeof lintFiles>>
> =>
  lintFiles(y8(), {
    files: { "a.md": text },
    settings: { extends: [documents()], rules: { "docs/link-target-exists": "off" } },
  }).pipe(
    Effect.map(
      Arr.map(({ fix }) =>
        pipe(
          Option.fromUndefinedOr(fix),
          Option.match({
            onNone: () => text,
            onSome: ({ start, end, text: put }) =>
              `${Str.takeLeft(start)(text)}${put}${Str.slice(end)(text)}`,
          }),
        ),
      ),
    ),
  );

test.each([
  { text: String.raw`[a](docs\b.md)`, fixed: "[a](docs/b.md)" },
  { text: String.raw`[a](<docs\b c.md>)`, fixed: "[a](<docs/b c.md>)" },
  { text: String.raw`[a]( docs\b.md )`, fixed: "[a]( docs/b.md )" },
  { text: String.raw`[a](docs\b.md "docs\b.md")`, fixed: String.raw`[a](docs/b.md "docs\b.md")` },
  { text: String.raw`日本 [語😀](資料\b.md) 後`, fixed: "日本 [語😀](資料/b.md) 後" },
  { text: String.raw`![](docs\b.png)`, fixed: "![](docs/b.png)" },
  { text: String.raw`[](docs\b.md)`, fixed: "[](docs/b.md)" },
  { text: String.raw`[a ](docs\b.md)`, fixed: "[a ](docs/b.md)" },
  { text: String.raw`[a\]](docs\b.md)`, fixed: String.raw`[a\]](docs/b.md)` },
])("docs/link-forward-slash corrects the destination only: $text", ({ text, fixed }) =>
  Effect.gen(function* slashes() {
    const found = yield* corrected(text);

    expect(found).toStrictEqual([fixed]);
  }).pipe(services.runPromise),
);

test("docs/link-forward-slash corrects an image and the link around it apart", () =>
  Effect.gen(function* nested() {
    const found = yield* corrected(String.raw`[![x](a\b.png)](docs\c.md)`);

    expect(pipe(found, Arr.sortBy(Str.Order))).toStrictEqual([
      String.raw`[![x](a/b.png)](docs\c.md)`,
      String.raw`[![x](a\b.png)](docs/c.md)`,
    ]);
  }).pipe(services.runPromise));

test.each([
  { name: "a reference link", text: "[c][r]\n\n[r]: docs\\b.md" },
  {
    name: "a reference link named like its target",
    text: "[c][docs\\b.md]\n\n[docs\\b.md]: docs\\b.md",
  },
  { name: "an escaped backslash", text: String.raw`[a](docs\\b.md "docs\b.md")` },
])("docs/link-forward-slash reports $name without a correction", ({ text }) =>
  Effect.gen(function* unfixed() {
    const found = yield* corrected(text);

    expect(found).toStrictEqual([text]);
  }).pipe(services.runPromise),
);
