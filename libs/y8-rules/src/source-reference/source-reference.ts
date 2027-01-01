import { afterPrefix, groupOf, joinAll, segments, withoutSuffix } from "@r_masseater/quinvaro";
import { Array as Arr, Match, Option, Predicate, Result, String as Str, flow, pipe } from "effect";

import { PATH_SEPARATOR } from "#/path-separator.ts";

/** @hime5 y8-rules.source-reference.github-reference-type */
interface GithubReference {
  readonly kind: "github";
  readonly owner: string;
  readonly repo: string;
  readonly path: string;
  readonly symbol: Option.Option<string>;
  readonly ref: Option.Option<string>;
}

/** @hime5 y8-rules.source-reference.npm-reference-type */
interface NpmReference {
  readonly kind: "npm";
  readonly name: string;
  readonly version: Option.Option<string>;
}

/** @hime5 y8-rules.source-reference.reference */
type Reference = GithubReference | NpmReference;

type Repository = Pick<GithubReference, "owner" | "repo">;

/** @hime5 y8-rules.source-reference.github-scheme */
const GITHUB_SCHEME = "github:";

/** @hime5 y8-rules.source-reference.npm-scheme */
const NPM_SCHEME = "npm:";

/** @hime5 y8-rules.source-reference.github-host */
const GITHUB_HOST = "github.com";

/** @hime5 y8-rules.source-reference.owner-pattern */
const OWNER_PATTERN = /^[A-Za-z\d](?:[A-Za-z\d-]*[A-Za-z\d])?$/u;

/** @hime5 y8-rules.source-reference.repo-pattern */
const REPO_PATTERN = /^[\w.-]+$/u;

/** @hime5 y8-rules.source-reference.branch-kinds */
const BRANCH_KINDS: ReadonlySet<string> = new Set(["tree", "blob"]);

/** @hime5 y8-rules.source-reference.commit-hash */
const COMMIT = /^[0-9a-f]{40}$/u;

/** @hime5 y8-rules.source-reference.symbol-marker */
const SYMBOL_MARKER = "#";

/** @hime5 y8-rules.source-reference.npm-reference */
const NPM_REFERENCE =
  /^(?<name>(?:@[a-z\d~-][a-z\d._~-]*\/)?[a-z\d~-][a-z\d._~-]*)(?:@(?<version>.*))?$/u;

/** @hime5 y8-rules.source-reference.exact-version */
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[\da-z.-]+)?(?:\+[\da-z.-]+)?$/iu;

/** @hime5 y8-rules.source-reference.dist-tag */
const DIST_TAG = /^[a-z][\w.-]*$/iu;

/** @hime5 y8-rules.source-reference.symbol */
const SYMBOL = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/u;

/** @hime5 y8-rules.source-reference.line-anchor */
const LINE_ANCHOR = /^L\d+(?:-L\d+)?$/u;

/** @hime5 y8-rules.source-reference.unusable-segment */
const UNUSABLE_SEGMENTS: ReadonlySet<string> = new Set(["", ".", ".."]);

/** @hime5 y8-rules.source-reference.grammar */
const GRAMMAR =
  "`github:<owner>/<repo>[/<path>][#<symbol>]` or `npm:<package>[@<version>]`, where the path names a file or directory of the default branch and the symbol is a declared name such as `Config` or `Config.validate`, and the version is an exact version such as `1.2.3` or a dist-tag such as `latest`";

const isOneSegment = Predicate.not(Str.includes(PATH_SEPARATOR));

const decoded = (segment: string): string =>
  pipe(
    segment,
    Option.liftThrowable(decodeURIComponent),
    Option.filter(isOneSegment),
    Option.getOrElse(() => segment),
  );

const isUsable = (segment: string): boolean => !UNUSABLE_SEGMENTS.has(segment);

const isRepo = (name: string): boolean => REPO_PATTERN.test(name) && isUsable(name);

const isBranch = (name: string): boolean => Str.isNonEmpty(name) && !COMMIT.test(name);

const partThat =
  (fits: (name: string) => boolean) =>
  (part: string | undefined): Option.Option<string> =>
    Option.filter(Option.fromUndefinedOr(part), fits);

const repositoryOf = (
  owner: string | undefined,
  repo: string | undefined,
): Option.Option<Repository> =>
  Option.all({
    owner: partThat((name) => OWNER_PATTERN.test(name))(owner),
    repo: partThat(isRepo)(repo),
  });

const decodedNames: (path: readonly string[]) => readonly string[] = Arr.map(decoded);

const pathProblem = (names: readonly string[]): Option.Option<string> => {
  const written = Option.getOrElse(
    Option.liftPredicate(joinAll(names), Str.isNonEmpty),
    () => PATH_SEPARATOR,
  );
  return Option.liftPredicate(
    `The path ${written} has an empty, \`.\` or \`..\` segment or a trailing slash. Write the path from the repository root without a trailing slash.`,
    () => !pipe(names, Arr.every(isUsable)),
  );
};

const symbolProblem = (symbol: string): Option.Option<string> => {
  if (LINE_ANCHOR.test(symbol)) {
    return Option.some(
      `#${symbol} is a line number, and a line number goes stale as soon as the file changes. Name the declaration instead, such as #Config.`,
    );
  }
  return Option.liftPredicate(
    `#${symbol} is not a declared name. Write a name such as #Config or #Config.validate.`,
    () => !SYMBOL.test(symbol),
  );
};

const pathlessSymbol = (
  names: readonly string[],
  symbol: Option.Option<string>,
): Option.Option<string> =>
  Option.liftPredicate(
    "A symbol needs the file that declares it. Write github:<owner>/<repo>/<path>#<symbol>.",
    () => Arr.isReadonlyArrayEmpty(names) && Option.isSome(symbol),
  );

const githubReference = (text: string): Result.Result<Reference, string> => {
  const [place, ...afterPlace] = Str.split(text, SYMBOL_MARKER);
  const [owner, repo, ...path] = segments(place);
  const names = decodedNames(path);
  const symbol = pipe(
    Option.liftPredicate(afterPlace, Arr.isReadonlyArrayNonEmpty),
    Option.map(Arr.join(SYMBOL_MARKER)),
  );
  const problem = pipe(
    pathProblem(names),
    Option.orElse(() => pipe(symbol, Option.flatMap(symbolProblem))),
    Option.orElse(() => pathlessSymbol(names, symbol)),
  );
  return pipe(
    repositoryOf(owner, repo),
    Result.fromOption(() => `${GITHUB_SCHEME}${text} is not a repository path. Write ${GRAMMAR}.`),
    Result.flatMap((repository) =>
      Option.match(problem, {
        onNone: (): Result.Result<Reference, string> =>
          Result.succeed({
            kind: "github",
            ...repository,
            path: joinAll(names),
            symbol,
            ref: Option.none(),
          }),
        onSome: Result.fail,
      }),
    ),
  );
};

const versionProblem = (version: string): Option.Option<string> =>
  Option.liftPredicate(
    `@${version} is neither an exact version nor a dist-tag. Write a version such as @1.2.3 or a tag such as @latest.`,
    () => !EXACT_VERSION.test(version) && !DIST_TAG.test(version),
  );

const npmReference = (text: string): Result.Result<Reference, string> => {
  const found = NPM_REFERENCE.exec(text);
  const version = groupOf("version")(found);
  return pipe(
    version,
    Option.flatMap(versionProblem),
    Option.match({
      onNone: () =>
        pipe(
          groupOf("name")(found),
          Option.map((name): Reference => ({ kind: "npm", name, version })),
          Result.fromOption(() => `${NPM_SCHEME}${text} is not a package name. Write ${GRAMMAR}.`),
        ),
      onSome: (problem) => Result.fail(problem),
    }),
  );
};

const parseReference = (destination: string): Option.Option<Result.Result<Reference, string>> =>
  pipe(
    destination,
    afterPrefix(GITHUB_SCHEME),
    Option.map(githubReference),
    Option.orElse(() => pipe(destination, afterPrefix(NPM_SCHEME), Option.map(npmReference))),
  );

const githubDescription = ({ owner, repo, path, symbol, ref }: GithubReference): string => {
  const place = Option.match(Option.liftPredicate(path, Str.isNonEmpty), {
    onNone: () => `${owner}/${repo}`,
    onSome: (found) => `${owner}/${repo}/${found}`,
  });
  const fragment = Option.match(symbol, {
    onNone: () => "",
    onSome: (found) => `#${found}`,
  });
  const branch = Option.match(ref, {
    onNone: () => "",
    onSome: (found) => ` on ${found}`,
  });
  return `github:${place}${fragment}${branch}`;
};

const npmDescription = ({ name, version }: NpmReference): string =>
  Option.match(version, {
    onNone: () => `npm:${name}`,
    onSome: (found) => `npm:${name}@${found}`,
  });

export const describeReference = (reference: Reference): string =>
  Match.value(reference).pipe(
    Match.discriminatorsExhaustive("kind")({
      github: githubDescription,
      npm: npmDescription,
    }),
  );

const branchReference = (url: URL): Option.Option<Reference> => {
  const [, owner, repo, kind, ref, ...path] = pipe(
    url.pathname,
    withoutSuffix(PATH_SEPARATOR),
    segments,
  );
  return pipe(
    Option.all({
      repository: repositoryOf(owner, repo),
      kind: partThat((name) => BRANCH_KINDS.has(name))(kind),
      branch: partThat(isBranch)(ref),
    }),
    Option.map(({ repository, branch }) => ({
      kind: "github",
      ...repository,
      path: joinAll(decodedNames(path)),
      symbol: Option.none(),
      ref: Option.some(decoded(branch)),
    })),
  );
};

const branchLinkReference = flow(
  Option.liftThrowable((destination: string) => new URL(destination)),
  Option.filter(({ protocol, hostname }) => protocol === "https:" && hostname === GITHUB_HOST),
  Option.flatMap(branchReference),
);

export const referenceOf = (destination: string): Option.Option<Reference> =>
  pipe(
    parseReference(destination),
    Option.flatMap(Result.getSuccess),
    Option.orElse(() => branchLinkReference(destination)),
  );

export const referenceProblem = (destination: string): Option.Option<string> =>
  Option.flatMap(parseReference(destination), Result.getFailure);
