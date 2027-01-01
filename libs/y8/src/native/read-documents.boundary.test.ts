import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { testRepository } from "@r_masseater/vpa-lintframe/testing";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { y8 } from "#/index.ts";

import { readDocuments } from "./index.ts";

layer(nodeServices)((it) => {
  it.effect(
    "a path that cannot be read fails with the path, and one that does not exist is left out",
    () =>
      Effect.gen(function* unreadable() {
        const { root } = yield* testRepository(y8(), { "a.md": "# A\n", "docs/b.md": "# B\n" });
        const failure = yield* readDocuments(root, ["a.md", "docs"], { tree: false }).pipe(
          Effect.flip,
        );
        const read = yield* readDocuments(root, ["a.md", "gone.md"], { tree: false });

        expect(failure.message).toContain("docs: ");
        expect(
          pipe(
            read,
            Arr.map(({ path, text }) => ({ path, text })),
          ),
        ).toStrictEqual([{ path: "a.md", text: "# A\n" }]);
      }),
  );
});
