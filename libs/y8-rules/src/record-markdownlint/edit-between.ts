import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 y8-rules.record-markdownlint.edit */
type Edit = readonly [start: number, deleted: number, inserted: string];

const sharedStart = (one: readonly string[], other: readonly string[]): number =>
  pipe(
    Arr.zip(one, other),
    Arr.takeWhile(([left, right]) => left === right),
    Arr.length,
  );

export const editBetween = (before: string, after: string): Edit => {
  const [old, changed] = [Str.split(before, ""), Str.split(after, "")];
  const start = sharedStart(old, changed);
  const end = sharedStart(
    pipe(old, Arr.drop(start), Arr.reverse),
    pipe(changed, Arr.drop(start), Arr.reverse),
  );
  return [start, old.length - end - start, Str.slice(start, changed.length - end)(after)];
};
