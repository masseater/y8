import { once } from "@r_masseater/quinvaro";
import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 y8.listed-files.separator */
const SEPARATOR = "/";

/** @hime5 y8.listed-files.listed-files */
export interface ListedFiles {
  readonly lists: (path: string) => boolean;
  readonly exists: (path: string) => boolean;
  readonly under: (directory: string) => readonly string[];
}

const directoriesOf = (path: string): readonly string[] => {
  const names = Str.split(path, SEPARATOR);
  return pipe(
    names,
    Arr.map((_name, depth) => Arr.join(Arr.take(names, depth), SEPARATOR)),
    Arr.dedupe,
  );
};

const byDirectory = (files: Iterable<string>): ReadonlyMap<string, readonly string[]> => {
  const found = new Map<string, string[]>();
  for (const file of files) {
    for (const directory of directoriesOf(file)) {
      found.getOrInsertComputed(directory, () => []).push(file);
    }
  }
  return found;
};

export const listedFiles = (paths: Iterable<string>): ListedFiles => {
  const files = new Set(paths);
  const directories = once(() => byDirectory(files));
  return {
    lists: (path) => files.has(path),
    exists: (path) => files.has(path) || directories().has(path),
    under: (directory) => directories().get(directory) ?? [],
  };
};
