import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 y8.paths.separator */
const SEPARATOR = "/";

/** @hime5 y8.paths.parent */
const PARENT = "..";

/** @hime5 y8.paths.current */
const CURRENT = ".";

/** @hime5 y8.paths.last */
const LAST = 1;

/** @hime5 y8.paths.suffix */
const SUFFIX = /[#?]/u;

export const directoryOf = (file: string): string =>
  pipe(Str.split(file, SEPARATOR), Arr.dropRight(LAST), Arr.join(SEPARATOR));

export const joinPath = (...parts: readonly string[]): string =>
  pipe(parts, Arr.filter(Str.isNonEmpty), Arr.join(SEPARATOR));

export const normalized = (path: string): Option.Option<string> => {
  const kept: string[] = [];
  for (const part of Str.split(path, SEPARATOR)) {
    if (part === PARENT) {
      if (Arr.isArrayEmpty(kept)) {
        return Option.none();
      }
      kept.pop();
    } else if (Str.isNonEmpty(part) && part !== CURRENT) {
      kept.push(part);
    }
  }
  return Option.some(Arr.join(kept, SEPARATOR));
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
  pipe(Str.split(withoutSuffix(destination), SEPARATOR), Arr.map(nameFrom), Arr.join(SEPARATOR));

export const linkTarget =
  (file: string) =>
  (destination: string): Option.Option<string> =>
    pipe(
      Option.liftPredicate(pathFrom(destination), Str.isNonEmpty),
      Option.filter((path) => !Str.startsWith(SEPARATOR)(path)),
      Option.flatMap((path) => normalized(joinPath(directoryOf(file), path))),
    );
