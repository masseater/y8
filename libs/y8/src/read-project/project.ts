import { Array as Arr, Effect, Option, Predicate, Schema, String as Str, pipe } from "effect";

import type { PackageManifest, Project } from "#/config/index.ts";
import { failedWith } from "#/errors.ts";
import { native } from "#/native/index.ts";

/**
 * File name that marks a directory as a package.
 * @hime5 y8.project.manifest
 */
const MANIFEST = "package.json";

/**
 * Path separator used when splitting and joining repository paths.
 * @hime5 y8.project.separator
 */
const SEPARATOR = "/";

/**
 * Step that leaves out the file name itself when listing its parent directories.
 * @hime5 y8.project.one
 */
const ONE = 1;

/** Lists the directories that contain a file, from its own up to the repository root. */
const ancestorsOf = (file: string): readonly string[] => {
  const parts = Str.split(file, SEPARATOR);
  return Arr.makeBy(parts.length, (index) =>
    pipe(parts, Arr.take(parts.length - ONE - index), Arr.join(SEPARATOR)),
  );
};

/** Gives the path of the package.json a directory would hold. */
const manifestFileOf = (directory: string): string =>
  pipe([directory, MANIFEST], Arr.filter(Str.isNonEmpty), Arr.join(SEPARATOR));

/** Parses JSON text without failing, giving nothing when it is malformed. */
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

/** Reads a package.json text into the package found in a directory, when it holds a JSON object. */
const manifestFrom =
  (directory: string) =>
  (text: string | null): Option.Option<PackageManifest> =>
    pipe(
      Option.fromNullishOr(text),
      Option.flatMap(decodeJson),
      Option.filter(Predicate.isObject),
      Option.map((data): PackageManifest => ({ directory, data })),
    );

/** Repository root and the files of the project and of the run that rules may look up. */
export interface ProjectInput {
  readonly root: string;
  readonly projectFiles: readonly string[];
  readonly files: readonly string[];
}

/** Gives the path prefix that files inside a directory start with, empty for the root. */
const prefixOf = (directory: string): string =>
  pipe(
    Option.liftPredicate(directory, Str.isNonEmpty),
    Option.map((value) => `${value}${SEPARATOR}`),
    Option.getOrElse(() => ""),
  );

/** Tells whether a path lies inside a directory. */
const isUnder = (directory: string): ((path: string) => boolean) =>
  Str.startsWith(prefixOf(directory));

/** Reads the package manifests around the linted files and exposes file lookups that rules use. */
export const readProject = Effect.fn("y8.project")(function* readProject(input: ProjectInput) {
  const listed: ReadonlySet<string> = new Set([...input.projectFiles, ...input.files]);
  const all = Arr.fromIterable(listed);
  const directories = pipe(
    input.files,
    Arr.flatMap(ancestorsOf),
    Arr.dedupe,
    Arr.filter((directory) => listed.has(manifestFileOf(directory))),
  );
  const addon = yield* native;
  const texts = yield* Effect.try({
    try: () => addon.readTexts(input.root, pipe(directories, Arr.map(manifestFileOf))),
    catch: failedWith("y8 could not read package.json"),
  });
  const manifests: ReadonlyMap<string, PackageManifest> = new Map(
    pipe(
      Arr.zip(directories, texts),
      Arr.flatMap(([directory, text]) => Option.toArray(manifestFrom(directory)(text))),
      Arr.map((manifest): readonly [string, PackageManifest] => [manifest.directory, manifest]),
    ),
  );
  return {
    readText: (path): string | undefined =>
      pipe(
        Arr.head(addon.readTexts(input.root, [path])),
        Option.flatMap(Option.fromNullishOr),
        Option.getOrUndefined,
      ),
    exists: (path): boolean => listed.has(path) || pipe(all, Arr.some(isUnder(path))),
    under: (directory): readonly string[] => pipe(all, Arr.filter(isUnder(directory))),
    manifestOf: (file): PackageManifest | undefined =>
      pipe(
        ancestorsOf(file),
        Arr.findFirst((directory) => Option.fromNullishOr(manifests.get(directory))),
        Option.getOrUndefined,
      ),
  } satisfies Project;
});
