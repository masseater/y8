import { Array as Arr, Effect, Option, pipe } from "effect";

import { TAG, descendants, parseDocuments } from "#/native/index.ts";
import type { ReadDocument, SourceFile, ToolError } from "#/native/index.ts";

import { destinationIn } from "./destinations.ts";

/** @hime5 y8.links.link-at */
export interface LinkAt {
  readonly path: string;
  readonly line: number;
  readonly destination: string;
}

const linksOfDocument = ({ path, document }: ReadDocument): readonly LinkAt[] =>
  pipe(
    Option.toArray(document()),
    Arr.flatMap(({ root, positionOf }) =>
      pipe(
        descendants(root),
        Arr.filter((node) => node.type === TAG.link),
        Arr.map(({ start, data }): LinkAt => ({
          path,
          line: positionOf(start).line,
          destination: destinationIn(data),
        })),
      ),
    ),
  );

/** @stability experimental */
export const linksIn = (
  files: readonly SourceFile[],
): Effect.Effect<readonly LinkAt[], ToolError> =>
  pipe(parseDocuments(files), Effect.map(Arr.flatMap(linksOfDocument)));
