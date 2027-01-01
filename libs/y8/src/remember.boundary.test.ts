import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { run } from "@r_masseater/node-repo/process";
import { defineLinter } from "@r_masseater/vpa-lintframe";
import { testRepository } from "@r_masseater/vpa-lintframe/testing";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { expect } from "vite-plus/test";

import { codeTextOf, defineRule, y8 } from "./index.ts";
import type { Linted } from "./lint.test.fixture.ts";
import { lint } from "./lint.ts";

type Rule = ReturnType<typeof defineRule>;

type Files = Parameters<typeof testRepository>[1];

/** @hime5 y8.test.remember.places */
interface Places {
  readonly fs: FileSystem.FileSystem;
  readonly at: (path: string) => string;
  readonly write: (files: Files) => Linted<void>;
}

/** @hime5 y8.test.remember.edit */
type Edit = (places: Places) => Linted<void>;

/** @hime5 y8.test.remember.lockfile */
const LOCKFILE = "node_modules/.pnpm/lock.yaml";

/** @hime5 y8.test.remember.make-old */
const MAKE_OLD = [".", "-exec", "touch", "-h", "-t", "202001010000", "{}", "+"];

/** @hime5 y8.test.remember.linter */
const linter = defineLinter({
  files: ["**/*.md"],
  scope: "file",
  settings: Schema.Struct({}),
  lint,
});

const written =
  (files: Files): Edit =>
  ({ write }) =>
    write(files);

const removed =
  (path: string): Edit =>
  ({ fs, at }) =>
    fs.remove(at(path), { recursive: true });

const linked =
  (path: string, target: string): Edit =>
  ({ fs, at }) =>
    fs.symlink(target, at(path));

const inTurn =
  (...edits: readonly Edit[]): Edit =>
  (places) =>
    Effect.forEach(edits, (edit) => edit(places), { concurrency: 1, discard: true });

/** @hime5 y8.test.remember.checked */
interface Checked {
  readonly found: readonly string[];
  readonly looked: readonly string[];
}

/** @hime5 y8.test.remember.checks */
interface Checks {
  readonly first: Checked;
  readonly second: Checked;
  readonly fresh: Checked;
}

/** @hime5 y8.test.remember.plan */
interface Plan {
  readonly files: Edit;
  readonly ruleNoting: (note: (file: string) => void) => Rule;
  readonly between: Edit;
}

const checkedIn = (root: string, ruleNoting: Plan["ruleNoting"]): Linted<Checked> =>
  Effect.gen(function* check() {
    yield* run("find", MAKE_OLD, { cwd: root });
    const looked: string[] = [];
    const looks = ruleNoting((file) => {
      looked.push(file);
    });
    const { findings } = yield* linter.check({
      key: "y8",
      root,
      configFiles: [],
      settings: {
        plugins: { local: linter.definePlugin({ rules: { looks } }) },
        rules: { "local/looks": "error" },
      },
      arguments: [],
    });
    const found = pipe(
      findings,
      Arr.map(({ file, message }) => `${file} ${message}`),
    );
    return { found, looked: pipe(looked, Arr.sortBy(Str.Order)) };
  });

const placesIn = ({
  root,
  write,
}: Pick<Places, "write"> & { readonly root: string }): Linted<Places> =>
  Effect.gen(function* places() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return { fs, write, at: (name) => path.join(root, name) };
  });

const checksAround = ({ files, ruleNoting, between }: Plan): Linted<Checks> =>
  Effect.gen(function* around() {
    const repository = yield* testRepository(y8(), {
      [LOCKFILE]: "",
      ".gitignore": "node_modules\n",
    });
    const places = yield* placesIn(repository);
    const checked = checkedIn(repository.root, ruleNoting);
    yield* files(places);
    const first = yield* checked;
    yield* between(places);
    const second = yield* checked;
    yield* removed("node_modules/.cache")(places);
    const fresh = yield* checked;
    return { first, second, fresh };
  }).pipe(Effect.scoped);

type RuleContext = Parameters<Parameters<typeof defineRule>[0]["create"]>[0];

const nameIn = (manifest: RuleContext["manifest"]): string =>
  pipe(
    Option.fromUndefinedOr(manifest),
    Option.match({
      onNone: () => "nothing",
      onSome: ({ directory, data }) => `${String(data["name"])} in ${directory}`,
    }),
  );

/** @hime5 y8.test.remember.looks */
const LOOKS: Readonly<Record<string, (context: RuleContext, path: string) => string>> = {
  exists: ({ exists }, path) => String(exists(path)),
  under: ({ filesUnder }, path) => Arr.join(filesUnder(path), " "),
  read: ({ readText }, path) => readText(path) ?? "nothing",
  own: ({ manifest }) => nameIn(manifest),
  manifest: ({ manifestOf }, path) => nameIn(manifestOf(path)),
};

const seenBy = (context: RuleContext, words: string): string => {
  const [name, path = ""] = Str.split(words, " ");
  return pipe(
    Rec.get(LOOKS, name),
    Option.map((look) => look(context, path)),
    Option.getOrElse(() => "no such look"),
  );
};

/** @hime5 y8.test.remember.files */
const FILES = inTurn(
  written({
    "nothing.md": "# Nothing\n",
    "exists.md": "`exists later.txt` `exists docs/v2`\n",
    "under.md": "`under docs/v2`\n",
    "all.md": "`under`\n",
    "read.md": "`read docs/latest/guide.txt` `read later.txt`\n",
    "packages/a/own.md": "`own`\n",
    "manifest.md": "`manifest packages/b/src/index.ts`\n",
    "docs/v2/guide.txt": "two",
    "docs/v3/guide.txt": "three",
    "packages/a/index.ts": "",
    "packages/b/src/index.ts": "",
    "package.json": '{ "name": "root" }',
  }),
  linked("docs/latest", "v2"),
);

const ruleNoting: Plan["ruleNoting"] = (note) =>
  defineRule({
    meta: { description: "Says what it sees", readsOtherFiles: true },
    create: (context) => {
      note(context.filename);
      return {
        code: (node): void => {
          context.report({ node, message: seenBy(context, codeTextOf(context)(node)) });
        },
      };
    },
  });

/** @hime5 y8.test.remember.change */
interface Change {
  readonly name: string;
  readonly between: Edit;
  readonly looked: readonly string[];
}

/** @hime5 y8.test.remember.changes */
const CHANGES: readonly Change[] = [
  {
    name: "a file appears",
    between: written({ "later.txt": "later" }),
    looked: ["all.md", "exists.md", "read.md"],
  },
  {
    name: "a file that is read through a link to a directory changes",
    between: written({ "docs/v2/guide.txt": "another" }),
    looked: ["read.md"],
  },
  {
    name: "a link to a directory points elsewhere",
    between: inTurn(removed("docs/latest"), linked("docs/latest", "v3")),
    looked: ["read.md"],
  },
  {
    name: "a file appears in a directory",
    between: written({ "docs/v2/more.txt": "more" }),
    looked: ["all.md", "exists.md", "under.md"],
  },
  {
    name: "a directory is gone",
    between: removed("docs/v2"),
    looked: ["all.md", "exists.md", "read.md", "under.md"],
  },
  {
    name: "a package.json changes",
    between: written({ "package.json": '{ "name": "renamed" }' }),
    looked: ["manifest.md", "packages/a/own.md"],
  },
  {
    name: "a nearer package.json appears",
    between: written({ "packages/b/package.json": '{ "name": "b" }' }),
    looked: ["all.md", "manifest.md"],
  },
  {
    name: "git stops listing a file that stays",
    between: written({ ".git/info/exclude": "docs/v2\n" }),
    looked: ["all.md", "exists.md", "under.md"],
  },
];

layer(nodeServices)("findings of a rule that looks at other files", (it) => {
  it.effect("are remembered while nothing it looked at changed", () =>
    Effect.gen(function* remembers() {
      const { first, second, fresh } = yield* checksAround({
        files: FILES,
        ruleNoting,
        between: () => Effect.void,
      });

      expect(second).toStrictEqual({ found: first.found, looked: [] });
      expect(fresh).toStrictEqual(first);
    }),
  );

  it.effect.each(CHANGES)("are what a first check reports after $name", ({ between, looked }) =>
    Effect.gen(function* looksAgain() {
      const { first, second, fresh } = yield* checksAround({ files: FILES, ruleNoting, between });

      expect(second).toStrictEqual({ found: fresh.found, looked });
      expect(second.found).not.toStrictEqual(first.found);
    }),
  );
});
