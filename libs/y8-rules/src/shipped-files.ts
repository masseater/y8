import { afterPrefix, ancestors, below, stringsIn, trimSlashes } from "@r_masseater/quinvaro";
import { joinPath, normalized } from "@r_masseater/y8";
import type { defineRule } from "@r_masseater/y8";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import { Minimatch } from "minimatch";

type RuleContext = Parameters<Parameters<typeof defineRule>[0]["create"]>[0];

type PackageManifest = NonNullable<RuleContext["manifest"]>;

/** @hime5 y8-rules.shipped-files.separator */
const SEPARATOR = "/";

/** @hime5 y8-rules.shipped-files.left-out-unless-named */
const LEFT_OUT_UNLESS_NAMED = "!*/{.gitignore,.npmignore}";

/** @hime5 y8-rules.shipped-files.decided-by-npm */
const DECIDED_BY_NPM: readonly string[] = [
  "/package.json",
  "/readme{,.*[^~$]}",
  "/copying{,.*[^~$]}",
  "/license{,.*[^~$]}",
  "/licence{,.*[^~$]}",
  "!/node_modules",
  "!.npmrc",
  "!/package-lock.json",
  "!/yarn.lock",
  "!/pnpm-lock.yaml",
  "!/bun.lockb",
  "!*/*/**/{.gitignore,.npmignore}",
  "!*/**/{.svn,.hg,CVS,.DS_Store,._*,npm-debug.log,*.orig,.*.swp}",
  "!*/**/{.lock-wscript,.wafpickle-*,build/config.gypi,archived-packages/**}",
];

/** @hime5 y8-rules.shipped-files.line */
interface Line {
  readonly glob: Minimatch;
  readonly leadingTo: Minimatch;
  readonly onlyDirectories: boolean;
}

const withoutEndSlashes = trimSlashes({ trailing: true });

const globOf = (entry: string, { matchBase }: { readonly matchBase: boolean }): Minimatch =>
  new Minimatch(withoutEndSlashes(entry), {
    dot: true,
    flipNegate: true,
    matchBase,
    nocase: true,
  });

const lineOf = (entry: string): Line => ({
  glob: globOf(entry, { matchBase: true }),
  leadingTo: globOf(entry, { matchBase: false }),
  onlyDirectories: Str.endsWith(SEPARATOR)(entry),
});

const formsOf = (path: string): readonly string[] => [path, `${SEPARATOR}${path}`];

const matchesFile =
  (file: string) =>
  ({ glob, onlyDirectories }: Line): boolean =>
    !onlyDirectories &&
    pipe(
      formsOf(file),
      Arr.some((path) => glob.match(path)),
    );

const matchesDirectory =
  (directory: string) =>
  ({ glob, leadingTo }: Line): boolean =>
    pipe(
      formsOf(directory),
      Arr.some(
        (path) =>
          glob.match(path) ||
          glob.match(`${path}${SEPARATOR}`) ||
          (!glob.negate && leadingTo.match(path, true)),
      ),
    );

const isPacked = (lines: readonly Line[]): ((file: string) => boolean) => {
  const takes = (matches: (line: Line) => boolean): boolean =>
    pipe(
      lines,
      Arr.findLast(matches),
      Option.exists(({ glob }) => !glob.negate),
    );
  return (file) =>
    takes(matchesFile(file)) &&
    pipe(
      ancestors(file),
      Arr.filter(Str.isNonEmpty),
      Arr.every((directory) => takes(matchesDirectory(directory))),
    );
};

const asRead = (entry: string): string => {
  const rooted = pipe(
    afterPrefix(`.${SEPARATOR}`)(entry),
    Option.match({ onNone: () => entry, onSome: (path) => `${SEPARATOR}${path}` }),
  );
  if (Str.endsWith(`${SEPARATOR}*`)(rooted)) {
    return `${rooted}*`;
  }
  return rooted;
};

const entriesOf = ({ data }: PackageManifest): Option.Option<readonly string[]> =>
  pipe(
    Option.fromNullishOr(data["files"]),
    Option.filter(Predicate.isIterable),
    Option.map((files) =>
      pipe(Arr.fromIterable(files), Arr.filter(Predicate.isString), Arr.map(asRead)),
    ),
  );

const commandsOf = ({ data }: PackageManifest): readonly string[] =>
  pipe(
    Option.fromNullishOr(data["bin"]),
    Option.match({
      onNone: () =>
        pipe(
          Option.liftPredicate(data["directories"], Predicate.hasProperty("bin")),
          Option.map(({ bin }) => bin),
          Option.filter(Predicate.isString),
          Option.map((directory) => `${directory}${SEPARATOR}**`),
          Option.toArray,
        ),
      onSome: stringsIn,
    }),
    Arr.flatMap((file) => Option.toArray(normalized(file))),
  );

const requiredBy = (manifest: PackageManifest): readonly string[] =>
  pipe(
    [manifest.data["browser"], manifest.data["main"]],
    Arr.filter(Predicate.isString),
    Arr.appendAll(commandsOf(manifest)),
    Arr.map((file) => `${SEPARATOR}${file}`),
  );

const linesOf = (
  { exists, filesUnder }: RuleContext,
  manifest: PackageManifest,
): Option.Option<readonly Line[]> => {
  const pathOf = (entry: string): Option.Option<string> =>
    pipe(
      normalized(lineOf(entry).glob.pattern),
      Option.map((path) => joinPath(manifest.directory, path)),
    );
  const isDirectory = (path: string): boolean => Arr.isReadonlyArrayNonEmpty(filesUnder(path));
  const isFile = (entry: string): boolean =>
    !lineOf(entry).onlyDirectories &&
    Option.exists(pathOf(entry), (path) => exists(path) && !isDirectory(path));
  const withContents = (entry: string): readonly string[] => {
    if (Option.exists(pathOf(entry), isDirectory)) {
      return [entry, `${entry}${SEPARATOR}**`];
    }
    return [entry];
  };
  return pipe(
    entriesOf(manifest),
    Option.map((entries) => {
      const isPattern = Predicate.not(isFile);
      const patterns = pipe(entries, Arr.filter(isPattern), Arr.flatMap(withContents));
      const files = pipe(entries, Arr.filter(isFile), Arr.reverse);
      return pipe(
        [...patterns, LEFT_OUT_UNLESS_NAMED, ...files, ...DECIDED_BY_NPM, ...requiredBy(manifest)],
        Arr.map(lineOf),
      );
    }),
  );
};

export const shippedBy = (
  context: RuleContext,
  manifest: PackageManifest,
): Option.Option<(path: string) => boolean> =>
  pipe(
    linesOf(context, manifest),
    Option.map((lines) => {
      const inPackage = below(manifest.directory);
      const isShipped = (file: string): boolean => Option.exists(inPackage(file), isPacked(lines));
      return (path) =>
        Option.isSome(inPackage(path)) &&
        Arr.match(context.filesUnder(path), {
          onEmpty: () => isShipped(path),
          onNonEmpty: Arr.some(isShipped),
        });
    }),
  );
