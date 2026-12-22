import { toolFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { callAddon } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Option, pipe } from "effect";

import type { MarkdownNode } from "#/config/index.ts";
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

const destinationOf = (node: MarkdownNode): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(node.data["destination"]),
    Option.filter((value): value is string => typeof value === "string"),
  );

const linkNodes = (node: MarkdownNode): readonly MarkdownNode[] => {
  const below = pipe(node.children, Arr.flatMap(linkNodes));
  if (node.type === TAG.link) {
    return [node, ...below];
  }
  return below;
};

const linksOfResult = (result: ReadOutput): readonly LinkAt[] =>
  pipe(
    Option.fromNullishOr(result.source),
    Option.map(sourceView),
    Option.flatMap(documentOf),
    Option.map(({ root, positionOf }) =>
      pipe(
        linkNodes(root),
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
      call: (addon) => addon.parseTexts(files, { keepTree: true }),
      failWith: toolFailed,
    }),
    Effect.map(Arr.flatMap(linksOfResult)),
  );
