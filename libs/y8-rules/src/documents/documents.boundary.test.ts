import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import type { Y8Settings } from "#/y8-types.ts";

import { documents } from "./index.ts";

const messagesIn = Effect.fn(function* messagesIn(
  text: string,
  settings: Y8Settings = documents(),
) {
  const found = yield* lintFiles(y8(), { files: { "a.md": `# A\n\n${text}\n` }, settings });
  return pipe(
    found,
    Arr.map(({ rule, message }) => `${rule} ${message}`),
  );
});

const emailFinding = (email: string): string =>
  `docs/no-email Email address ${email}; refer to the person another way`;

/** @hime5 y8-rules.test.documents.local-path */
const LOCAL_PATH =
  "docs/no-local-path Absolute path from a personal machine; use a path relative to the repository";

const corrected = Effect.fn(function* corrected(text: string) {
  const found = yield* lintFiles(y8(), {
    files: { "a.md": text },
    settings: { extends: [documents()], rules: { "docs/link-target-exists": "off" } },
  });
  return pipe(
    found,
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
  );
});

layer(nodeServices)("docs/no-email", (it) => {
  it.effect.each([
    "![l](https://example.com/logo@2x.png)",
    "<https://example.com/LOGO@2X.PNG>",
    "`pnpm add react@next.js`",
  ])("a file name with an at sign is not an email address: %s", (text) =>
    Effect.gen(function* fileName() {
      const found = yield* messagesIn(text);

      expect(found).toStrictEqual([]);
    }),
  );

  it.effect.each([
    { text: "Ask alice@example.sh.", email: "alice@example.sh" },
    { text: "[a](https://example.com/?email=alice@example.com)", email: "alice@example.com" },
    { text: "[a](mailto:alice@example.com)", email: "alice@example.com" },
    { text: "Ask <alice@example.com>.", email: "alice@example.com" },
  ])("an email address is reported wherever it is written: $text", ({ text, email }) =>
    Effect.gen(function* address() {
      const found = yield* messagesIn(text);

      expect(found).toStrictEqual([emailFinding(email)]);
    }),
  );

  it.effect("the address of a service is not reported, in any letter case", () =>
    Effect.gen(function* service() {
      const found = yield* messagesIn(
        "git@github.com Git@GitHub.com noreply@anthropic.com alice@github.com",
      );

      expect(found).toStrictEqual([emailFinding("alice@github.com")]);
    }),
  );
});

layer(nodeServices)("docs/no-local-path", (it) => {
  it.effect.each([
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
    }),
  );

  it.effect.each([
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
    }),
  );
});

layer(nodeServices)("docs/link-forward-slash", (it) => {
  it.effect.each([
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
    }),
  );

  it.effect("docs/link-forward-slash corrects an image and the link around it apart", () =>
    Effect.gen(function* nested() {
      const found = yield* corrected(String.raw`[![x](a\b.png)](docs\c.md)`);

      expect(pipe(found, Arr.sortBy(Str.Order))).toStrictEqual([
        String.raw`[![x](a/b.png)](docs\c.md)`,
        String.raw`[![x](a\b.png)](docs/c.md)`,
      ]);
    }),
  );

  it.effect.each([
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
    }),
  );
});
