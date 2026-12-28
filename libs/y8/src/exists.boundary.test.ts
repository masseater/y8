import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { run } from "@r_masseater/node-repo/process";
import { testRepository } from "@r_masseater/vpa-lintframe/testing";
import { Array as Arr, Effect, FileSystem, ManagedRuntime, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { definePlugin, defineRule, y8 } from "./index.ts";

/** @hime5 y8.test.project.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 y8.test.project.paths */
const PATHS = ["docs/v2", "docs/v2/guide.md", "docs/latest", "gone.md", "ignored.md"];

/** @hime5 y8.test.project.exists-rule */
const exists = defineRule({
  meta: { description: "Tells which paths exist", readsOtherFiles: true },
  create: (context) => ({
    document: (): void => {
      for (const path of pipe(PATHS, Arr.filter(context.exists))) {
        context.report({ line: 1, message: path });
      }
    },
  }),
});

test("a path exists when git lists it, and a link is listed whatever it points to", () =>
  Effect.gen(function* listed() {
    const fileSystem = yield* FileSystem.FileSystem;
    const { root, lint } = yield* testRepository(y8(), {
      ".gitignore": "ignored.md\n",
      "a.md": "# A\n",
      "gone.md": "# Gone\n",
      "ignored.md": "# Ignored\n",
      "docs/v2/guide.md": "# Guide\n",
    });
    yield* fileSystem.symlink("v2", `${root}/docs/latest`);
    yield* run("git", ["add", "."], { cwd: root });
    yield* fileSystem.remove(`${root}/gone.md`);
    const findings = yield* lint(
      {
        plugins: { local: definePlugin({ rules: { exists } }) },
        rules: { "local/exists": "error" },
      },
      ["a.md"],
    );

    expect(
      pipe(
        findings,
        Arr.map(({ message }) => message),
      ),
    ).toStrictEqual(["docs/v2", "docs/v2/guide.md", "docs/latest"]);
  }).pipe(Effect.scoped, services.runPromise));
