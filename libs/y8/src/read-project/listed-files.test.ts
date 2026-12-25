import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { array, constantFrom, record } from "fast-check";

import { listedFiles } from "./listed-files.ts";
import type { ListedFiles } from "./listed-files.ts";

/** @hime5 y8.test.listed-files.runs */
const RUNS = 500;

/** @hime5 y8.test.listed-files.fixed-seed */
const FIXED_SEED = 1;

/** @hime5 y8.test.listed-files.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FIXED_SEED];

/** @hime5 y8.test.listed-files.depth */
const DEPTH = { maxLength: 4 };

/** @hime5 y8.test.listed-files.most-paths */
const MOST_PATHS = { maxLength: 8 };

/** @hime5 y8.test.listed-files.answers */
const ANSWERS = "answers";

/** @hime5 y8.test.listed-files.path */
const path = array(constantFrom("a", "ab", "b", ""), DEPTH).map((names) => Arr.join(names, "/"));

const isBelow = (directory: string): ((file: string) => boolean) => {
  if (Str.isEmpty(directory)) {
    return () => true;
  }
  return Str.startsWith(`${directory}/`);
};

const searched = (paths: readonly string[]): ListedFiles => {
  const files = Arr.dedupe(paths);
  const lists = (file: string): boolean => Arr.contains(files, file);
  const under = (directory: string): readonly string[] =>
    pipe(files, Arr.filter(isBelow(directory)));
  return {
    lists,
    under,
    exists: (file) => lists(file) || Arr.isReadonlyArrayNonEmpty(under(file)),
  };
};

/** @hime5 y8.test.listed-files.answer */
interface Answer {
  readonly query: string;
  readonly lists: boolean;
  readonly exists: boolean;
  readonly under: readonly string[];
}

const answersOf = (files: ListedFiles, queries: readonly string[]): readonly Answer[] =>
  pipe(
    queries,
    Arr.map((query) => ({
      query,
      lists: files.lists(query),
      exists: files.exists(query),
      under: [...files.under(query)],
    })),
  );

oracleProperty({
  id: "y8.listed-files",
  owns: ["src/read-project/listed-files.ts#listedFiles"],
  law: {
    statement:
      "A path exists when it is a listed file or a listed file is below it, and the files under a directory are the listed files below it in the order of the list. Every file is under the empty path.",
    authority:
      "The write-markdown-rules skill: exists tells whether git lists a file or directory, and filesUnder gives the files git lists under a directory.",
    limits: "A path that is not written the way git writes it, such as ./a, is no other path.",
  },
  histories: {
    arbitrary: record({ paths: array(path, MOST_PATHS), queries: array(path, MOST_PATHS) }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ paths, queries }) => answersOf(searched(paths), queries),
  driver: ({ paths, queries }, observe) => {
    observe(ANSWERS, answersOf(listedFiles(paths), queries));
  },
  check: (_plan, observations, expected) => {
    const answers = pipe(
      observations,
      Arr.findFirst(({ checkpoint }) => checkpoint === ANSWERS),
      Option.map(({ value }) => value),
      Option.getOrUndefined,
    );
    return differs(ANSWERS, "files found by path", answers, expected) ?? pass;
  },
});
