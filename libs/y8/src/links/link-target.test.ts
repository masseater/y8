import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
import { array, constantFrom, nat, oneof, record } from "fast-check";

import { linkTarget } from "./link-target.ts";

/** @hime5 y8.test.link-target.runs */
const RUNS = 500;

/** @hime5 y8.test.link-target.one */
const ONE = 1;

/** @hime5 y8.test.link-target.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 y8.test.link-target.depth */
const DEPTH = 3;

/** @hime5 y8.test.link-target.longest-name */
const LONGEST_NAME = 4;

/** @hime5 y8.test.link-target.target */
const TARGET = "target";

/** @hime5 y8.test.link-target.outside */
const OUTSIDE = "outside the repository";

/** @hime5 y8.test.link-target.characters */
const CHARACTERS = ["a", "2", "3", "F", ".", " ", "#", "?", "%", "&", ":", "@", "+", "日", "😀"];

/** @hime5 y8.test.link-target.name */
interface Name {
  readonly name: string;
  readonly written: string;
}

/** @hime5 y8.test.link-target.encoded */
const encoded = array(constantFrom(...CHARACTERS), { minLength: ONE, maxLength: LONGEST_NAME })
  .map((characters) => Arr.join(characters, ""))
  .filter((name) => name !== "." && name !== "..")
  .map((name): Name => ({ name, written: encodeURIComponent(name) }));

/** @hime5 y8.test.link-target.as-written */
const asWritten = constantFrom<Name[]>(
  { name: "日本.md", written: "日本.md" },
  { name: "100%", written: "100%" },
  { name: "%E3%81", written: "%E3%81" },
  { name: "a%2Fb", written: "a%2Fb" },
  { name: "%23", written: "%2523" },
  { name: "a&b.md", written: "a&b.md" },
);

/** @hime5 y8.test.link-target.name-lists */
const names = array(oneof(encoded, asWritten), { minLength: ONE, maxLength: DEPTH });

/** @hime5 y8.test.link-target.directories */
const directories = array(constantFrom("docs", "a b"), { maxLength: DEPTH });

const pathOf = (parts: readonly string[]): string => Arr.join(parts, "/");

oracleProperty({
  id: "y8.link-target",
  owns: ["src/links/link-target.ts#linkTarget"],
  law: {
    statement:
      "A relative destination names the file whose names it writes, percent-encoded or as they are, from the directory of the document. What follows # or ? is no part of the name, and .. above the root names nothing.",
    authority:
      "The write-markdown-rules skill: localTargetOf gives the target resolved against the directory of the file, without # or ? parts. The URL standard: percent-decoding, and %2F does not separate names.",
    limits: "Destinations with a scheme or a leading slash are not relative.",
  },
  histories: {
    arbitrary: record({
      directory: directories,
      above: nat({ max: DEPTH }),
      names,
      suffix: constantFrom("", "#top", "?raw=1", "?a#b", "#a?b/c"),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ directory, above, names: below }) => {
    if (above > directory.length) {
      return OUTSIDE;
    }
    return pathOf([
      ...Arr.dropRight(directory, above),
      ...pipe(
        below,
        Arr.map(({ name }) => name),
      ),
    ]);
  },
  driver: ({ directory, above, names: below, suffix }, observe) => {
    const written = pathOf([
      ...pipe(
        Arr.makeBy(DEPTH, () => ".."),
        Arr.take(above),
      ),
      ...pipe(
        below,
        Arr.map(({ written: name }) => name),
      ),
    ]);
    const target = linkTarget(pathOf([...directory, "index.md"]))(`${written}${suffix}`);
    observe(
      TARGET,
      Option.getOrElse(target, () => OUTSIDE),
    );
  },
  check: (_plan, observations, expected) => {
    const target = pipe(
      observations,
      Arr.findFirst(({ checkpoint }) => checkpoint === TARGET),
      Option.map(({ value }) => value),
      Option.getOrUndefined,
    );
    return differs(TARGET, "file that the destination names", target, expected) ?? pass;
  },
});
