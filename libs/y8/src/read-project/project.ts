import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { ancestors, join } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, Predicate, Schema, pipe } from "effect";

import { textReader } from "#/native/index.ts";
import type { ToolError, ToolServices } from "#/native/index.ts";

import { listNames } from "./list-names.ts";
import { listedFiles } from "./listed-files.ts";

/** @hime5 y8.project.package-manifest */
export interface PackageManifest {
  readonly directory: string;
  readonly data: Readonly<Record<string, unknown>>;
}

/** @hime5 y8.project.project */
export interface Project {
  readonly readText: (path: string) => string | undefined;
  readonly exists: (path: string) => boolean;
  readonly under: (directory: string) => readonly string[];
  readonly manifestOf: (file: string) => PackageManifest | undefined;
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

/** @hime5 y8.project.project-input */
export interface ProjectInput {
  readonly root: string;
  readonly files: readonly string[];
}

/** @stability experimental */
export const readProject: (input: ProjectInput) => Effect.Effect<Project, ToolError, ToolServices> =
  Effect.fn(function* readProject({ root, files }) {
    const textOf = yield* textReader(root);
    const names = yield* listNames(root);
    const listed = listedFiles([...names, ...files]);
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
      manifestOf: (file) => pipe(ancestors(file), Arr.findFirst(manifestIn), Option.getOrUndefined),
    } satisfies Project;
  });
