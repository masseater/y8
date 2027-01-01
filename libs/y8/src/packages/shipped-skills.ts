import { segments } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { RuleContext } from "#/run-rules/index.ts";

/** @hime5 y8.shipped-skills.directory */
const SKILL_DIRECTORY = "skills";

/** @hime5 y8.shipped-skills.filename */
const SKILL_FILENAME = "SKILL.md";

/** @hime5 y8.shipped-skills.segments */
const SKILL_SEGMENTS = 3;

export const skillNameFromPath = (path: string): Option.Option<string> => {
  const [directory, name, file] = Arr.takeRight(segments(path), SKILL_SEGMENTS);
  return pipe(
    Option.fromNullishOr(name),
    Option.filter(Str.isNonEmpty),
    Option.filter(() => directory === SKILL_DIRECTORY && file === SKILL_FILENAME),
  );
};

/** @hime5 y8.shipped-skills.names-by */
const skillNamesBy = new WeakMap<RuleContext["filesUnder"], readonly string[]>();

const skillNamesOf = (filesUnder: RuleContext["filesUnder"]): readonly string[] =>
  pipe(
    filesUnder(""),
    Arr.flatMap((path) => Option.toArray(skillNameFromPath(path))),
    Arr.dedupe,
  );

export const skillNamesIn = ({ filesUnder }: RuleContext): readonly string[] =>
  skillNamesBy.getOrInsertComputed(filesUnder, () => skillNamesOf(filesUnder));
