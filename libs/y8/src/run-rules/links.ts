import { toolFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { callAddon } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { descendants, destinationOf } from "#/markdown.ts";
import { native, sourceView, TAG } from "#/native/index.ts";
import type { ReadOutput, SourceFile } from "#/native/index.ts";

import { documentOf } from "./document.ts";

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 y8.links.link-at */
export interface LinkAt {
  readonly path: string;
  readonly line: number;
  readonly destination: string;
}

const linksOfResult = (result: ReadOutput): readonly LinkAt[] =>
  pipe(
    Option.fromNullishOr(result.source),
    Option.map(sourceView),
    Option.flatMap(documentOf),
    Option.map(({ root, positionOf }) =>
      pipe(
        descendants(root),
        Arr.filter(({ type }) => type === TAG.link),
        Arr.flatMap((node) =>
          pipe(
            destinationOf(node),
            Option.map((destination): LinkAt => ({
              path: result.path,
              line: positionOf(node.start).line,
              destination,
            })),
            Option.toArray,
          ),
        ),
      ),
    ),
    Option.getOrElse((): readonly LinkAt[] => []),
  );

/** @stability experimental */
export const linksIn = (
  files: readonly SourceFile[],
): Effect.Effect<readonly LinkAt[], ToolError> =>
  pipe(
    callAddon({
      addon: native,
      name: "y8",
      files: files.length,
      call: (addon) => addon.parseTexts(files, { tree: true, comments: false }),
      failWith: toolFailed,
    }),
    Effect.map(Arr.flatMap(linksOfResult)),
  );
