import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

/** @hime5 y8.list-names.list */
const LIST = [
  "ls-files",
  "-z",
  "-t",
  "--cached",
  "--deleted",
  "--others",
  "--exclude-standard",
] as const;

/** @hime5 y8.list-names.deleted */
const DELETED = "R ";

const isDeleted = Str.startsWith(DELETED);

const nameOf = Str.slice(DELETED.length);

/** @stability experimental */
export const listNames = (
  root: string,
): Effect.Effect<
  readonly string[],
  Effect.Error<ReturnType<typeof run>>,
  Effect.Services<ReturnType<typeof run>>
> =>
  Effect.map(run("git", LIST, { cwd: root }), (output) => {
    const entries = pipe(Str.split(output, "\0"), Arr.filter(Str.isNonEmpty));
    const deleted = new Set(pipe(entries, Arr.filter(isDeleted), Arr.map(nameOf)));
    return pipe(
      entries,
      Arr.map(nameOf),
      Arr.filter((name) => !deleted.has(name)),
    );
  });
