import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { join } from "@r_masseater/quinvaro";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { Array as Arr, Effect, Option, Predicate, Schema, pipe } from "effect";

import { openMarkdown } from "#/read-markdown/index.ts";
import type { ToolError, ToolServices } from "#/read-markdown/index.ts";

import { listedFiles } from "./listed-files.ts";

/** @hime5 y8.project.package-manifest */
export interface PackageManifest {
  readonly directory: string;
  readonly data: Readonly<Record<string, unknown>>;
}

/** @hime5 y8.project.project-files */
export interface ProjectFiles {
  readonly readText: (path: string) => string | undefined;
  readonly exists: (path: string) => boolean;
  readonly under: (directory: string) => readonly string[];
  readonly manifestIn: (directory: string) => Option.Option<PackageManifest>;
}

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const manifestFrom =
  (directory: string) =>
  (text: string): Option.Option<PackageManifest> =>
    pipe(
      decodeJson(text),
      Option.filter(Predicate.isObject),
      Option.map((data): PackageManifest => ({ directory, data })),
    );

type LintCall = Parameters<Parameters<typeof defineLinter>[0]["lint"]>[0];

/** @stability experimental */
export const readProject: (
  call: Pick<LintCall, "root" | "listing">,
) => Effect.Effect<ProjectFiles, ToolError, ToolServices> = Effect.fn(function* readProject({
  root,
  listing,
}) {
  const { findText } = yield* openMarkdown;
  const textOf = (path: string): Option.Option<string> => findText(root, path);
  const entries = yield* listing;
  const listed = listedFiles(
    pipe(
      entries,
      Arr.map(({ path }) => path),
    ),
  );
  const manifests = new Map<string, Option.Option<PackageManifest>>();
  const manifestIn = (directory: string): Option.Option<PackageManifest> =>
    manifests.getOrInsertComputed(directory, () =>
      pipe(
        Option.liftPredicate(join(directory)(PACKAGE_JSON_FILE), listed.lists),
        Option.flatMap(textOf),
        Option.flatMap(manifestFrom(directory)),
      ),
    );
  return {
    readText: (path) => Option.getOrUndefined(textOf(path)),
    exists: listed.exists,
    under: listed.under,
    manifestIn,
  } satisfies ProjectFiles;
});
