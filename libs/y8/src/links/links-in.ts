import { Array as Arr, Effect, Option, pipe } from "effect";

import { TAG, descendants, openMarkdown } from "#/read-markdown/index.ts";
import type { ReadTree, SourceFile, ToolError, ToolServices } from "#/read-markdown/index.ts";

import { destinationIn } from "./destinations.ts";

/** @hime5 y8.links.link-at */
export interface LinkAt {
  readonly path: string;
  readonly line: number;
  readonly destination: string;
}

const linksOfDocument = ({ path, document }: ReadTree): readonly LinkAt[] =>
  pipe(
    Option.toArray(document()),
    Arr.flatMap(({ source: { ast, positionOf } }) =>
      pipe(
        descendants(ast),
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
): Effect.Effect<readonly LinkAt[], ToolError, ToolServices> =>
  pipe(
    openMarkdown,
    Effect.flatMap(({ parseTrees }) => parseTrees(files)),
    Effect.map(Arr.flatMap(linksOfDocument)),
  );
