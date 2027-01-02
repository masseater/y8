import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, Record as Rec, String as Str, pipe } from "effect";

import { readme } from "./index.ts";

/** @hime5 y8-rules.test.shipped-files.always-shipped */
const ALWAYS_SHIPPED: readonly string[] = ["COPYING", "LICENSE", "README.ja.md", "package.json"];

/** @hime5 y8-rules.test.shipped-files.other-files */
const OTHER_FILES: readonly string[] = [
  "CHANGELOG.md",
  "LICENSE-MIT",
  "bin/x.js",
  "dist/a.js",
  "dist/a.js.map",
  "docs/.gitignore",
  "docs/a.md",
  "docs/x/.gitignore",
  "docs/x/b.md",
  "index.js",
  "pnpm-lock.yaml",
  "src/a.ts",
];

const reportedLinks = Effect.fn(function* reportedLinks(
  fields: string,
  targets: readonly string[],
  present: readonly string[] = [...ALWAYS_SHIPPED, ...OTHER_FILES],
) {
  const links = pipe(
    targets,
    Arr.map((target) => `[${target}](${target})`),
    Arr.join("\n\n"),
  );
  const files = Rec.fromIterableWith(present, (file) => [`libs/demo/${file}`, ""]);
  const findings = yield* lintFiles(y8(), {
    files: {
      ...files,
      "docs/guide.md": "# Guide\n",
      "libs/demo/README.md": `# demo\n\nDemo does one thing.\n\n${links}\n`,
      "libs/demo/package.json": `{ "name": "demo", ${fields} }`,
    },
    settings: readme(),
    selected: ["libs/demo/README.md"],
  });
  return pipe(
    findings,
    Arr.filter(({ rule }) => rule === "readme/no-unshipped-links"),
    Arr.map(({ message }) => message),
  );
});

/** @hime5 y8-rules.test.shipped-files.never-shipped */
const NEVER_SHIPPED: readonly string[] = [
  ".npmrc",
  "bun.lockb",
  "package-lock.json",
  "pnpm-lock.yaml",
  "src/.DS_Store",
  "src/._a",
  "src/.a.js.swp",
  "src/.hg/a",
  "src/.lock-wscript",
  "src/.svn/a",
  "src/.wafpickle-1",
  "src/CVS/a",
  "src/a.js.orig",
  "src/archived-packages/a",
  "src/build/config.gypi",
  "src/npm-debug.log",
  "sub/.npmrc",
  "yarn.lock",
];

/** @hime5 y8-rules.test.shipped-files.shipped-by-everything */
const SHIPPED_BY_EVERYTHING: readonly string[] = [
  "CVS/a",
  "LICENCE",
  "a.orig",
  "docs/.hidden.md",
  "src/keep.js",
  "sub/package-lock.json",
  "sub/yarn.lock",
];

const messageFor = (path: string): string =>
  `${path} is not in the npm package, so this link breaks on npmjs.com`;

layer(nodeServices)("files that npm packs", (it) => {
  it.effect.each([
    { fields: `"files": ["dist", "!dist/**/*.map"]`, shipped: ["dist/a.js"] },
    { fields: `"files": ["!dist/**/*.map", "dist"]`, shipped: ["dist/a.js", "dist/a.js.map"] },
    { fields: `"files": ["./dist"]`, shipped: ["dist/a.js", "dist/a.js.map"] },
    { fields: `"files": ["/dist/"]`, shipped: ["dist/a.js", "dist/a.js.map"] },
    { fields: `"files": ["docs/*"]`, shipped: ["docs/a.md", "docs/x/b.md"] },
    { fields: `"files": ["docs/*.md"]`, shipped: ["docs/a.md"] },
    { fields: `"files": ["*.md"]`, shipped: ["CHANGELOG.md"] },
    { fields: `"files": ["docs", "!x/"]`, shipped: ["docs/a.md"] },
    {
      fields: `"files": ["docs", "!docs/x/**", "*.md"]`,
      shipped: ["CHANGELOG.md", "docs/a.md"],
    },
    {
      fields: `"files": ["docs", "!docs/x", "docs/x/b.md"]`,
      shipped: ["docs/a.md", "docs/x/b.md"],
    },
    { fields: `"files": ["src/a.ts", "!src"]`, shipped: ["src/a.ts"] },
    { fields: `"files": ["docs/a.md/", "docs", "!doc*"]`, shipped: [] },
    {
      fields: `"files": ["docs/.gitignore", "docs/x/.gitignore"]`,
      shipped: ["docs/.gitignore"],
    },
    { fields: `"files": ["DOCS", "gone"]`, shipped: [] },
    {
      fields: `"files": ["**"]`,
      shipped: pipe(
        OTHER_FILES,
        Arr.filter((file) => file !== "pnpm-lock.yaml" && !Str.endsWith("/.gitignore")(file)),
      ),
    },
    { fields: `"files": "dist"`, shipped: [] },
  ])("a README links only what npm packs: $fields", ({ fields, shipped }) =>
    Effect.gen(function* packed() {
      const reported = yield* reportedLinks(fields, [...ALWAYS_SHIPPED, ...OTHER_FILES]);

      expect(reported).toStrictEqual(
        pipe(
          OTHER_FILES,
          Arr.filter((file) => !Arr.contains(shipped, file)),
          Arr.map((file) => messageFor(`libs/demo/${file}`)),
        ),
      );
    }),
  );
});

layer(nodeServices)("files that npm packs because another field names them", (it) => {
  it.effect.each([
    { fields: `"files": [], "bin": "./bin/x.js"`, shipped: ["bin/x.js"] },
    { fields: `"files": [], "bin": { "demo": "bin/x.js" }`, shipped: ["bin/x.js"] },
    { fields: `"files": [], "directories": { "bin": "./bin" }`, shipped: ["bin/x.js"] },
    { fields: `"files": [], "main": "index.js"`, shipped: ["index.js"] },
    { fields: `"files": [], "main": "./index.js"`, shipped: [] },
    { fields: `"files": [], "browser": "index.js"`, shipped: ["index.js"] },
  ])("a README links only what npm packs: $fields", ({ fields, shipped }) =>
    Effect.gen(function* packed() {
      const reported = yield* reportedLinks(fields, [...ALWAYS_SHIPPED, ...OTHER_FILES]);

      expect(reported).toStrictEqual(
        pipe(
          OTHER_FILES,
          Arr.filter((file) => !Arr.contains(shipped, file)),
          Arr.map((file) => messageFor(`libs/demo/${file}`)),
        ),
      );
    }),
  );
});

layer(nodeServices)("directories that npm packs", (it) => {
  it.effect(
    "a directory is in the package when a file in it is, and nothing outside the package is",
    () =>
      Effect.gen(function* directories() {
        const reported = yield* reportedLinks(`"files": ["docs/x"]`, ["docs", "src", "../../docs"]);

        expect(reported).toStrictEqual([messageFor("libs/demo/src"), messageFor("docs")]);
      }),
  );
});

layer(nodeServices)("files that npm decides on by itself", (it) => {
  it.effect("npm leaves some files out of a package that takes everything", () =>
    Effect.gen(function* everything() {
      const files = [...NEVER_SHIPPED, ...SHIPPED_BY_EVERYTHING];
      const reported = yield* reportedLinks(`"files": ["**"]`, files, files);

      expect(reported).toStrictEqual(
        pipe(
          NEVER_SHIPPED,
          Arr.map((file) => messageFor(`libs/demo/${file}`)),
        ),
      );
    }),
  );

  it.effect("npm takes the license and the README into a package without files", () =>
    Effect.gen(function* nothing() {
      const files = ["LICENCE", "LICENCE.txt", "Licence.md", "COPYING", "README.ja.md", "a.js"];
      const reported = yield* reportedLinks(`"files": []`, files, files);

      expect(reported).toStrictEqual([messageFor("libs/demo/a.js")]);
    }),
  );
});
