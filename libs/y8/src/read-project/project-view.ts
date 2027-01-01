import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { ancestors, join } from "@r_masseater/quinvaro";
import { Array as Arr, Option, pipe } from "effect";

import type { PackageManifest, ProjectFiles } from "./project.ts";

/** @hime5 y8.project-view.project */
export interface Project extends Omit<ProjectFiles, "manifestIn"> {
  readonly manifestOf: (file: string) => PackageManifest | undefined;
  readonly lookedAt: () => readonly string[];
}

export const projectView = (files: ProjectFiles): Project => {
  const places = new Set<string>();
  const noting =
    <Value>(look: (path: string) => Value) =>
    (path: string): Value => {
      places.add(path);
      return look(path);
    };
  const manifestIn = (directory: string): Option.Option<PackageManifest> => {
    places.add(join(directory)(PACKAGE_JSON_FILE));
    return files.manifestIn(directory);
  };
  return {
    readText: noting(files.readText),
    exists: noting(files.exists),
    under: noting(files.under),
    manifestOf: (file) => pipe(ancestors(file), Arr.findFirst(manifestIn), Option.getOrUndefined),
    lookedAt: () => Arr.fromIterable(places),
  };
};
