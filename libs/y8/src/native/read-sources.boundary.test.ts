import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { toolFailed } from "@r_masseater/vpa";
import { testRepository } from "@r_masseater/vpa-lintframe/testing";
import { Effect, ManagedRuntime } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { y8 } from "#/index.ts";

import { native } from "./index.ts";

/** @hime5 y8.test.read-sources.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

test("a path that cannot be read fails with the path, and one that does not exist is left out", () =>
  Effect.gen(function* unreadable() {
    const { root } = yield* testRepository(y8(), { "a.md": "# A\n", "docs/b.md": "# B\n" });
    const addon = yield* native;
    const read = (paths: readonly string[]): ReturnType<typeof addon.readSources> =>
      addon.readSources(root, paths, { tree: false });
    const failure = yield* Effect.try({
      try: () => read(["a.md", "docs"]),
      catch: toolFailed("y8"),
    }).pipe(Effect.flip);

    expect(failure.message).toContain("docs: ");
    expect(read(["a.md", "gone.md"])).toStrictEqual([{ path: "a.md", text: "# A\n" }]);
  }).pipe(Effect.scoped, services.runPromise));
