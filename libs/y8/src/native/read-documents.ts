import { toolFailed } from "@r_masseater/vpa";
import { callAddon } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Option, Result, identity, pipe } from "effect";

import { native } from "./addon.ts";
import type { Native, ReadOptions, ReadOutput, SourceFile, ToolError } from "./addon.ts";
import { documentOf } from "./document.ts";
import type { Document } from "./document.ts";
import { sourceView } from "./source.ts";

/** @hime5 y8.read-documents.read-document */
export interface ReadDocument {
  readonly path: string;
  readonly text: string | undefined;
  readonly document: () => Option.Option<Document>;
}

const readDocumentOf = ({ path, text, source }: ReadOutput): ReadDocument => ({
  path,
  text,
  document: () =>
    pipe(Option.fromNullishOr(source), Option.map(sourceView), Option.map(documentOf)),
});

const documentsFrom = (
  files: number,
  call: (addon: Native) => readonly ReadOutput[],
): Effect.Effect<readonly ReadDocument[], ToolError> =>
  pipe(
    callAddon({ addon: native, name: "y8", files, call, failWith: toolFailed }),
    Effect.map(Arr.map(readDocumentOf)),
  );

/** @stability experimental */
export const readDocuments = (
  root: string,
  paths: readonly string[],
  options: ReadOptions,
): Effect.Effect<readonly ReadDocument[], ToolError> =>
  documentsFrom(paths.length, (addon) => addon.readSources(root, paths, options));

/** @stability experimental */
export const parseDocuments = (
  files: readonly SourceFile[],
): Effect.Effect<readonly ReadDocument[], ToolError> =>
  documentsFrom(files.length, (addon) => addon.parseTexts(files, { tree: true }));

/** @stability experimental */
export const textReader = (
  root: string,
): Effect.Effect<(path: string) => Option.Option<string>, ToolError> =>
  pipe(
    native,
    Effect.map(
      (addon) => (path: string) =>
        pipe(
          Result.try({ try: () => addon.readText(root, path), catch: toolFailed("y8") }),
          Result.getOrThrowWith(identity),
          Option.fromNullishOr,
        ),
    ),
  );
