import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import type { Y8Settings } from "#/y8-settings.ts";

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

/** @hime5 y8-rules.test.documents.file-endings */
const FILE_ENDINGS: readonly string[] = Str.split(
  "avif bmp css csv gif htm html ico jpeg jpg json jsonc lock md.txt pdf png scss svg toml ts txt wasm webp woff xml yaml yml",
  " ",
);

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
    "`alice@localhost`",
    "`a@b.c`",
  ])("a file name or a word with an at sign is not an email address: %s", (text) =>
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
    { text: "x@ alice@example.com", email: "alice@example.com" },
    { text: "`a.b_c%d+e-f@x.yz`", email: "a.b_c%d+e-f@x.yz" },
    { text: "`az@az.az`", email: "az@az.az" },
    { text: "`AZ@AZ.AZ`", email: "AZ@AZ.AZ" },
    { text: "`09@09.az`", email: "09@09.az" },
    { text: "`a@b.co2`", email: "a@b.co" },
    { text: "`a@b.co.x`", email: "a@b.co" },
  ])("an email address is reported wherever it is written: $text", ({ text, email }) =>
    Effect.gen(function* address() {
      const found = yield* messagesIn(text);

      expect(found).toStrictEqual([emailFinding(email)]);
    }),
  );
});

layer(nodeServices)("what docs/no-email passes", (it) => {
  it.effect("the name of a picture, a style sheet or another file is not an email address", () =>
    Effect.gen(function* fileNames() {
      const names = pipe(
        FILE_ENDINGS,
        Arr.map((ending) => `\`file@2x.${ending}\``),
        Arr.join(" "),
      );
      const found = yield* messagesIn(names);

      expect(found).toStrictEqual([]);
    }),
  );

  it.effect("a domain after Japanese text is not an email address", () =>
    Effect.gen(function* domain() {
      const found = yield* messagesIn("末尾が日本@example.com の宛先");

      expect(found).toStrictEqual([]);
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
    { text: "[a\n](docs\\b.md)", fixed: "[a\n](docs/b.md)" },
    { text: "[a  \n](docs\\b.md)", fixed: "[a  \n](docs/b.md)" },
    { text: String.raw`[ ](docs\b.md)`, fixed: "[ ](docs/b.md)" },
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

layer(nodeServices)("the messages of the other documents rules", (it) => {
  it.effect.each([
    {
      text: "[a](gone/b.md)",
      message: "docs/link-target-exists Link target gone/b.md does not exist",
    },
    {
      text: "TODO",
      message: "docs/no-placeholder Placeholder text; open an issue for unfinished work",
    },
    {
      text: "[a](github:o/r/)",
      message:
        "docs/source-reference The path / has an empty, `.` or `..` segment or a trailing slash. Write the path from the repository root without a trailing slash.",
    },
  ])("$text", ({ text, message }) =>
    Effect.gen(function* told() {
      const found = yield* messagesIn(text);

      expect(found).toStrictEqual([message]);
    }),
  );
});
