import { ancestors } from "@r_masseater/quinvaro";
import { toolFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Predicate, Schema, String as Str, pipe } from "effect";

import type { PackageManifest, Project } from "#/config/index.ts";
import { native } from "#/native/index.ts";

/** @hime5 y8.project.manifest */
const MANIFEST = "package.json";

/** @hime5 y8.project.separator */
const SEPARATOR = "/";

const manifestFileOf = (directory: string): string =>
  pipe([directory, MANIFEST], Arr.filter(Str.isNonEmpty), Arr.join(SEPARATOR));

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const manifestFrom =
  (directory: string) =>
  (text: string | null): Option.Option<PackageManifest> =>
    pipe(
      Option.fromNullishOr(text),
      Option.flatMap(decodeJson),
      Option.filter(Predicate.isObject),
      Option.map((data): PackageManifest => ({ directory, data })),
    );

/** @hime5 y8.project.project-input */
export interface ProjectInput {
  readonly root: string;
  readonly files: readonly string[];
  readonly projectFiles: readonly string[];
}

type ToolError = Effect.Error<typeof installAll>;

const prefixOf = (directory: string): string =>
  pipe(
    Option.liftPredicate(directory, Str.isNonEmpty),
    Option.map((value) => `${value}${SEPARATOR}`),
    Option.getOrElse(() => ""),
  );

const isUnder = (directory: string): ((path: string) => boolean) =>
  Str.startsWith(prefixOf(directory));

/** @stability experimental */
export const readProject: (input: ProjectInput) => Effect.Effect<Project, ToolError> = Effect.fn(
  function* readProject(input) {
    const listed: ReadonlySet<string> = new Set([...input.projectFiles, ...input.files]);
    const all = Arr.fromIterable(listed);
    const directories = pipe(
      input.files,
      Arr.flatMap(ancestors),
      Arr.dedupe,
      Arr.filter((directory) => listed.has(manifestFileOf(directory))),
    );
    const addon = yield* native;
    const texts = yield* Effect.try({
      try: () => addon.readTexts(input.root, pipe(directories, Arr.map(manifestFileOf))),
      catch: toolFailed("y8 could not read package.json"),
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
          ancestors(file),
          Arr.findFirst((directory) => Option.fromNullishOr(manifests.get(directory))),
          Option.getOrUndefined,
        ),
    } satisfies Project;
  },
);
