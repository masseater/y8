import { callAddon } from "@r_masseater/lint-host";
import { Array as Arr, Effect, Option, pipe } from "effect";

import type { MarkdownNode } from "#/config/index.ts";
import { failedWith } from "#/errors.ts";
import type { Y8Error } from "#/errors.ts";
import { native, sourceView } from "#/native/index.ts";
import type { NativeResult, SourceFile } from "#/native/index.ts";

import { documentOf } from "./document.ts";

/** A link destination found in a document, with the file and line it sits on. */
export interface LinkAt {
  readonly path: string;
  readonly line: number;
  readonly destination: string;
}

/**
 * Native config that disables every built-in rule, used when only the parsed tree is wanted.
 * @hime5 y8.links.no-rules
 */
const NO_RULES = { default: false };

/** Reads the target URL stored on a link node. */
const destinationOf = (node: MarkdownNode): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(node.data["destination"]),
    Option.filter((value): value is string => typeof value === "string"),
  );

/** Collects every link node in a subtree. */
const linkNodes = (node: MarkdownNode): readonly MarkdownNode[] => {
  const below = pipe(node.children, Arr.flatMap(linkNodes));
  if (node.type === "link") {
    return [node, ...below];
  }
  return below;
};

/** Lists the links of one parsed file with their lines. */
const linksOfResult = (result: NativeResult): readonly LinkAt[] =>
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

/** Parses files with the native addon and lists every link they contain. */
export const linksIn = (files: readonly SourceFile[]): Effect.Effect<readonly LinkAt[], Y8Error> =>
  pipe(
    callAddon({
      addon: native,
      name: "y8",
      files: files.length,
      call: (addon) => addon.lint(files, { config: NO_RULES, keepTree: true, keepSource: true }),
      failWith: failedWith,
    }),
    Effect.map(Arr.flatMap(linksOfResult)),
  );
