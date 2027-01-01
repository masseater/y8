import { groupOf } from "@r_masseater/quinvaro";
import { Array as Arr, Match, Option, Predicate, Result, String as Str, flow, pipe } from "effect";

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

/** @hime5 y8-rules.source-reference.reference-scheme */
const GITHUB_SCHEME = "github:";

/** @hime5 y8-rules.source-reference.npm-scheme */
const NPM_SCHEME = "npm:";

export const hasReferenceScheme = (text: string): boolean =>
  Str.startsWith(GITHUB_SCHEME)(text) || Str.startsWith(NPM_SCHEME)(text);

/** @hime5 y8-rules.source-reference.branch-link */
const GITHUB_HOST = "github.com";

/** @hime5 y8-rules.source-reference.owner-pattern */
const OWNER_PATTERN = /^[A-Za-z\d](?:[A-Za-z\d-]*[A-Za-z\d])?$/u;

/** @hime5 y8-rules.source-reference.repo-pattern */
const REPO_PATTERN = /^[\w.-]+$/u;

/** @hime5 y8-rules.source-reference.branch-kinds */
const BRANCH_KINDS: ReadonlySet<string> = new Set(["tree", "blob"]);

/** @hime5 y8-rules.source-reference.min-branch-segments */
const MIN_BRANCH_SEGMENTS = 4;

/** @hime5 y8-rules.source-reference.trailing-segment */
const TRAILING_SEGMENT = 1;

/** @hime5 y8-rules.source-reference.commit-hash */
const COMMIT = /^[0-9a-f]{40}$/u;

/** @hime5 y8-rules.source-reference.github-reference */
const GITHUB_REFERENCE =
  /^github:(?<owner>[A-Za-z\d](?:[A-Za-z\d-]*[A-Za-z\d])?)\/(?<repo>[\w.-]+)(?:\/(?<path>[^#]*))?(?:#(?<symbol>.+))?$/u;

/** @hime5 y8-rules.source-reference.npm-reference */
const NPM_REFERENCE =
  /^npm:(?<name>(?:@[a-z\d~-][a-z\d._~-]*\/)?[a-z\d~-][a-z\d._~-]*)(?:@(?<version>.*))?$/u;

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

/** @hime5 y8-rules.source-reference.path-separator */
const SEPARATOR = "/";

/** @hime5 y8-rules.source-reference.no-path */
const NO_PATH = "";

/** @hime5 y8-rules.source-reference.grammar */
export const GRAMMAR =
  "`github:<owner>/<repo>[/<path>][#<symbol>]` or `npm:<package>[@<version>]`, where the path names a file or directory of the default branch and the symbol is a declared name such as `Config` or `Config.validate`, and the version is an exact version such as `1.2.3` or a dist-tag such as `latest`";

const isOneSegment = Predicate.not(Str.includes(SEPARATOR));

const decodedName = flow(Option.liftThrowable(decodeURIComponent), Option.filter(isOneSegment));

const decodedPath = (written: string): string =>
  pipe(
    Str.split(written, SEPARATOR),
    Arr.map((segment) => Option.getOrElse(decodedName(segment), () => segment)),
    Arr.join(SEPARATOR),
  );

const isUsable = (segment: string): boolean => !UNUSABLE_SEGMENTS.has(segment);

const pathProblem = (path: string): Option.Option<string> => {
  const written = Option.getOrElse(Option.liftPredicate(path, Str.isNonEmpty), () => SEPARATOR);
  return Option.liftPredicate(
    `The path ${written} has an empty, \`.\` or \`..\` segment or a trailing slash. Write the path from the repository root without a trailing slash.`,
    () => !pipe(Str.split(path, SEPARATOR), Arr.every(isUsable)),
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
  path: Option.Option<string>,
  symbol: Option.Option<string>,
): Option.Option<string> =>
  Option.liftPredicate(
    "A symbol needs the file that declares it. Write github:<owner>/<repo>/<path>#<symbol>.",
    () => Option.isNone(path) && Option.isSome(symbol),
  );

const githubReference = (destination: string): Result.Result<Reference, string> => {
  const found = GITHUB_REFERENCE.exec(destination);
  const path = pipe(groupOf("path")(found), Option.map(decodedPath));
  const symbol = groupOf("symbol")(found);
  const problem = pipe(
    path,
    Option.flatMap(pathProblem),
    Option.orElse(() => pipe(symbol, Option.flatMap(symbolProblem))),
    Option.orElse(() => pathlessSymbol(path, symbol)),
  );
  const repository = Option.all({
    owner: groupOf("owner")(found),
    repo: pipe(found, groupOf("repo"), Option.filter(isUsable)),
  });
  return pipe(
    repository,
    Result.fromOption(() => `${destination} is not a repository path. Write ${GRAMMAR}.`),
    Result.flatMap(({ owner, repo }) =>
      Option.match(problem, {
        onNone: (): Result.Result<Reference, string> =>
          Result.succeed({
            kind: "github",
            owner,
            repo,
            path: Option.getOrElse(path, () => NO_PATH),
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

const npmReference = (destination: string): Result.Result<Reference, string> => {
  const found = NPM_REFERENCE.exec(destination);
  const version = groupOf("version")(found);
  return pipe(
    version,
    Option.flatMap(versionProblem),
    Option.match({
      onNone: () =>
        pipe(
          groupOf("name")(found),
          Option.map((name): Reference => ({ kind: "npm", name, version })),
          Result.fromOption(() => `${destination} is not a package name. Write ${GRAMMAR}.`),
        ),
      onSome: (problem) => Result.fail(problem),
    }),
  );
};

export const parseReference = (destination: string): Result.Result<Reference, string> => {
  if (Str.startsWith(NPM_SCHEME)(destination)) {
    return npmReference(destination);
  }
  return githubReference(destination);
};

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

const trimTrailingEmpty = (rest: readonly string[]): readonly string[] => {
  if (Option.contains(Arr.last(rest), "")) {
    return Arr.dropRight(rest, TRAILING_SEGMENT);
  }
  return rest;
};

const pathOf = (rest: readonly string[]): string => {
  const trimmed = trimTrailingEmpty(rest);
  if (Arr.isReadonlyArrayNonEmpty(trimmed)) {
    return Arr.join(trimmed, SEPARATOR);
  }
  return NO_PATH;
};

const isValidBranchHeader = (
  owner: string | undefined,
  repo: string | undefined,
  kind: string | undefined,
): owner is string =>
  Predicate.isString(owner) &&
  Predicate.isString(repo) &&
  Predicate.isString(kind) &&
  OWNER_PATTERN.test(owner) &&
  REPO_PATTERN.test(repo) &&
  BRANCH_KINDS.has(kind);

const isValidBranchRef = (ref: string | undefined): ref is string =>
  Predicate.isString(ref) && Str.isNonEmpty(ref) && !COMMIT.test(ref);

const branchReferenceOf = (url: URL): Option.Option<Reference> => {
  if (url.protocol !== "https:" || url.hostname !== GITHUB_HOST) {
    return Option.none();
  }
  const rawParts = Str.split(url.pathname, SEPARATOR);
  const [, owner, repo, kind, ref, ...rest] = rawParts;
  if (
    rawParts.length <= MIN_BRANCH_SEGMENTS ||
    !isValidBranchHeader(owner, repo, kind) ||
    !Predicate.isString(repo) ||
    !isValidBranchRef(ref)
  ) {
    return Option.none();
  }
  return Option.some({
    kind: "github",
    owner,
    repo,
    path: decodedPath(pathOf(rest)),
    symbol: Option.none(),
    ref: Option.orElseSome(decodedName(ref), () => ref),
  });
};

export const branchLinkReference = (destination: string): Option.Option<Reference> =>
  pipe(
    Option.liftThrowable((raw: string) => new URL(raw))(destination),
    Option.flatMap(branchReferenceOf),
  );

export const referenceOf = (destination: string): Option.Option<Reference> =>
  pipe(
    Option.liftPredicate(destination, hasReferenceScheme),
    Option.flatMap((text) => Result.getSuccess(parseReference(text))),
    Option.orElse(() => branchLinkReference(destination)),
  );

export const referenceProblem = (destination: string): Option.Option<string> =>
  pipe(
    Option.liftPredicate(destination, hasReferenceScheme),
    Option.flatMap((text) =>
      Result.match(parseReference(text), {
        onFailure: Option.some,
        onSuccess: () => Option.none(),
      }),
    ),
  );
