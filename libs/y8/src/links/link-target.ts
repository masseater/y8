import { join, joinAll, parent, segments } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 y8.link-target.separator */
const SEPARATOR = "/";

/** @hime5 y8.link-target.above */
const ABOVE = "..";

/** @hime5 y8.link-target.current */
const CURRENT = ".";

/** @hime5 y8.link-target.suffix */
const SUFFIX = /[#?]/u;

export const directoryOf: (file: string) => string = parent;

export const joinPath = (...parts: readonly string[]): string =>
  pipe(parts, Arr.filter(Str.isNonEmpty), joinAll);

export const normalized = (path: string): Option.Option<string> => {
  const kept: string[] = [];
  for (const part of segments(path)) {
    if (part === ABOVE) {
      if (Arr.isArrayEmpty(kept)) {
        return Option.none();
      }
      kept.pop();
    } else if (Str.isNonEmpty(part) && part !== CURRENT) {
      kept.push(part);
    }
  }
  return Option.some(joinAll(kept));
};

const withoutSuffix = (destination: string): string =>
  Arr.headNonEmpty(Str.split(destination, SUFFIX));

const nameFrom = (written: string): string =>
  pipe(
    Option.liftThrowable(decodeURIComponent)(written),
    Option.filter((name) => !Str.includes(SEPARATOR)(name)),
    Option.getOrElse(() => written),
  );

const pathFrom = (destination: string): string =>
  pipe(segments(withoutSuffix(destination)), Arr.map(nameFrom), joinAll);

export const linkTarget =
  (file: string) =>
  (destination: string): Option.Option<string> =>
    pipe(
      Option.liftPredicate(pathFrom(destination), Str.isNonEmpty),
      Option.filter((path) => !Str.startsWith(SEPARATOR)(path)),
      Option.flatMap((path) => normalized(join(parent(file))(path))),
    );
