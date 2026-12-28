import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { installAll } from "@r_masseater/vpa";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, ManagedRuntime, Record as Rec, String as Str, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { recommended } from "./index.ts";

type ToolError = Effect.Error<typeof installAll>;

type Needs = Effect.Services<ReturnType<typeof lintFiles>>;

/** @hime5 y8-rules.test.shipped-files.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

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

const reportedLinks = (
  fields: string,
  targets: readonly string[],
): Effect.Effect<readonly string[], ToolError, Needs> => {
  const links = pipe(
    targets,
    Arr.map((target) => `[${target}](${target})`),
    Arr.join("\n\n"),
  );
  const files = Rec.fromIterableWith([...ALWAYS_SHIPPED, ...OTHER_FILES], (file) => [
    `libs/demo/${file}`,
    "",
  ]);
  return lintFiles(y8(), {
    files: {
      ...files,
      "docs/guide.md": "# Guide\n",
      "libs/demo/README.md": `# demo\n\nDemo does one thing.\n\n${links}\n`,
      "libs/demo/package.json": `{ "name": "demo", ${fields} }`,
    },
    settings: { extends: [recommended()] },
    selected: ["libs/demo/README.md"],
  }).pipe(
    Effect.map((findings) =>
      pipe(
        findings,
        Arr.filter(({ rule }) => rule === "readme/no-unshipped-links"),
        Arr.map(({ message }) => message),
      ),
    ),
  );
};

const messageFor = (path: string): string =>
  `${path} is not in the npm package, so this link breaks on npmjs.com`;

test.each([
  { fields: `"files": ["dist", "!dist/**/*.map"]`, shipped: ["dist/a.js"] },
  { fields: `"files": ["!dist/**/*.map", "dist"]`, shipped: ["dist/a.js", "dist/a.js.map"] },
  { fields: `"files": ["./dist"]`, shipped: ["dist/a.js", "dist/a.js.map"] },
  { fields: `"files": ["/dist/"]`, shipped: ["dist/a.js", "dist/a.js.map"] },
  { fields: `"files": ["docs/*"]`, shipped: ["docs/a.md", "docs/x/b.md"] },
  { fields: `"files": ["docs/*.md"]`, shipped: ["docs/a.md"] },
  { fields: `"files": ["*.md"]`, shipped: ["CHANGELOG.md"] },
  { fields: `"files": ["docs", "!x/"]`, shipped: ["docs/a.md"] },
  { fields: `"files": ["docs", "!docs/x", "docs/x/b.md"]`, shipped: ["docs/a.md", "docs/x/b.md"] },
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
  }).pipe(services.runPromise),
);

test("a directory is in the package when a file in it is, and nothing outside the package is", () =>
  Effect.gen(function* directories() {
    const reported = yield* reportedLinks(`"files": ["docs/x"]`, ["docs", "src", "../../docs"]);

    expect(reported).toStrictEqual([messageFor("libs/demo/src"), messageFor("docs")]);
  }).pipe(services.runPromise));
