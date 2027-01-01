import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { testRepository } from "@r_masseater/vpa-lintframe/testing";
import { Array as Arr, Effect, ManagedRuntime, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { y8 } from "#/index.ts";

import { readDocuments } from "./index.ts";

/** @hime5 y8.test.read-documents.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

test("a path that cannot be read fails with the path, and one that does not exist is left out", () =>
  Effect.gen(function* unreadable() {
    const { root } = yield* testRepository(y8(), { "a.md": "# A\n", "docs/b.md": "# B\n" });
    const failure = yield* readDocuments(root, ["a.md", "docs"], { tree: false }).pipe(Effect.flip);
    const read = yield* readDocuments(root, ["a.md", "gone.md"], { tree: false });

    expect(failure.message).toContain("docs: ");
    expect(
      pipe(
        read,
        Arr.map(({ path, text }) => ({ path, text })),
      ),
    ).toStrictEqual([{ path: "a.md", text: "# A\n" }]);
  }).pipe(Effect.scoped, services.runPromise));
