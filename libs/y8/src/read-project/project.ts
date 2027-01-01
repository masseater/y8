import { ancestors } from "@r_masseater/quinvaro";
import { toolFailed } from "@r_masseater/vpa";
import type { defineTool, installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Predicate, Result, Schema, identity, pipe } from "effect";

import type { PackageManifest, Project } from "#/config/index.ts";
import { native } from "#/native/index.ts";
import { joinPath } from "#/paths.ts";

import { listNames } from "./list-names.ts";
import { listedFiles } from "./listed-files.ts";

/** @hime5 y8.project.manifest */
const MANIFEST = "package.json";

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const manifestFrom =
  (directory: string) =>
  (text: string): Option.Option<PackageManifest> =>
    pipe(
      decodeJson(text),
      Option.filter(Predicate.isObject),
      Option.map((data): PackageManifest => ({ directory, data })),
    );

/** @hime5 y8.project.project-input */
export interface ProjectInput {
  readonly root: string;
  readonly files: readonly string[];
}

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @stability experimental */
export const readProject: (input: ProjectInput) => Effect.Effect<Project, ToolError, ToolServices> =
  Effect.fn(function* readProject({ root, files }) {
    const addon = yield* native;
    const names = yield* listNames(root);
    const listed = listedFiles([...names, ...files]);
    const manifests = new Map<string, Option.Option<PackageManifest>>();
    const textOf = (path: string): Option.Option<string> =>
      pipe(
        Result.try({ try: () => addon.readText(root, path), catch: toolFailed("y8") }),
        Result.getOrThrowWith(identity),
        Option.fromNullishOr,
      );
    const manifestIn = (directory: string): Option.Option<PackageManifest> =>
      manifests.getOrInsertComputed(directory, () =>
        pipe(
          Option.liftPredicate(joinPath(directory, MANIFEST), listed.lists),
          Option.flatMap(textOf),
          Option.flatMap(manifestFrom(directory)),
        ),
      );
    return {
      readText: (path) => Option.getOrUndefined(textOf(path)),
      exists: listed.exists,
      under: listed.under,
      manifestOf: (file) => pipe(ancestors(file), Arr.findFirst(manifestIn), Option.getOrUndefined),
    } satisfies Project;
  });
