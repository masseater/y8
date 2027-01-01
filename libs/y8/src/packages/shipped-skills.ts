import { SKILL_FILE } from "@r_masseater/glossary";
import { segments } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { RuleContext } from "#/run-rules/index.ts";

/** @hime5 y8.shipped-skills.directory */
const SKILL_DIRECTORY = "skills";

/** @hime5 y8.shipped-skills.segments */
const SKILL_SEGMENTS = 3;

export const skillNameFromPath = (path: string): Option.Option<string> => {
  const [directory, name, file] = Arr.takeRight(segments(path), SKILL_SEGMENTS);
  return pipe(
    Option.fromNullishOr(name),
    Option.filter(Str.isNonEmpty),
    Option.filter(() => directory === SKILL_DIRECTORY && file === SKILL_FILE),
  );
};

/** @hime5 y8.shipped-skills.names-by */
const skillNamesBy = new WeakMap<readonly string[], readonly string[]>();

const skillNamesAmong = (files: readonly string[]): readonly string[] =>
  pipe(
    files,
    Arr.flatMap((path) => Option.toArray(skillNameFromPath(path))),
    Arr.dedupe,
  );

export const skillNamesIn = ({ filesUnder }: RuleContext): readonly string[] =>
  skillNamesBy.getOrInsertComputed(filesUnder(""), skillNamesAmong);
