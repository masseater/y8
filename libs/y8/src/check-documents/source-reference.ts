import { groupOf } from "@r_masseater/node-repo/text";
import { Array as Arr, Match, Option, Result, String as Str, pipe } from "effect";

/** A pointer to a repository, file or declaration on GitHub, as written in a document link. */
export interface GithubReference {
  readonly kind: "github";
  readonly owner: string;
  readonly repo: string;
  readonly path: string;
  readonly symbol: Option.Option<string>;
  readonly ref: Option.Option<string>;
}

/** A pointer to a package on the npm registry, optionally at a version or dist-tag. */
export interface NpmReference {
  readonly kind: "npm";
  readonly name: string;
  readonly version: Option.Option<string>;
}

/** Any source pointer a document link can name, either on GitHub or on npm. */
export type Reference = GithubReference | NpmReference;

/**
 * Matches the github: or npm: prefix that marks a link as a source pointer.
 * @hime5 y8.source-reference.reference-scheme
 */
export const REFERENCE_SCHEME = /^(?<scheme>github|npm):/u;

/**
 * Matches a github.com tree or blob URL so a link to a branch can be suggested as a stable pointer
 * instead.
 * @hime5 y8.source-reference.branch-link
 */
const BRANCH_LINK =
  /^https:\/\/github\.com\/(?<owner>[A-Za-z\d](?:[A-Za-z\d-]*[A-Za-z\d])?)\/(?<repo>[\w.-]+)\/(?:tree|blob)\/(?<ref>[^/#?]+)(?:\/(?<path>[^#?]*[^/#?]))?(?:[#?].*)?$/u;

/**
 * Matches a full commit hash, which pins a link and so is not a branch.
 * @hime5 y8.source-reference.commit-hash
 */
const COMMIT = /^[0-9a-f]{40}$/u;

/**
 * Grammar of a github: pointer with owner, repository, optional path and optional symbol.
 * @hime5 y8.source-reference.github-reference
 */
const GITHUB_REFERENCE =
  /^github:(?<owner>[A-Za-z\d](?:[A-Za-z\d-]*[A-Za-z\d])?)\/(?<repo>[\w.-]+)(?:\/(?<path>[^#]+))?(?:#(?<symbol>.+))?$/u;

/**
 * Grammar of an npm: pointer with a package name and an optional version.
 * @hime5 y8.source-reference.npm-reference
 */
const NPM_REFERENCE =
  /^npm:(?<name>(?:@[a-z\d~-][a-z\d._~-]*\/)?[a-z\d~-][a-z\d._~-]*)(?:@(?<version>\S+))?$/u;

/**
 * Matches a full semantic version with optional prerelease and build parts.
 * @hime5 y8.source-reference.exact-version
 */
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[\da-z.-]+)?(?:\+[\da-z.-]+)?$/iu;

/**
 * Matches a dist-tag such as latest, the other accepted form of an npm version.
 * @hime5 y8.source-reference.dist-tag
 */
const DIST_TAG = /^[a-z][\w.-]*$/iu;

/**
 * Matches a declared name, optionally dotted, that a pointer may target.
 * @hime5 y8.source-reference.symbol
 */
const SYMBOL = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/u;

/**
 * Matches a GitHub line anchor, rejected because line numbers go stale when the file changes.
 * @hime5 y8.source-reference.line-anchor
 */
const LINE_ANCHOR = /^L\d+(?:-L\d+)?$/u;

/**
 * Matches an empty, current or parent path segment, none of which may appear in a pointer path.
 * @hime5 y8.source-reference.unusable-segment
 */
const UNUSABLE_SEGMENT = /^\.{0,2}$/u;

/**
 * Character that splits a pointer path into segments.
 * @hime5 y8.source-reference.path-separator
 */
const SEPARATOR = "/";

/**
 * Path recorded for a pointer that names the repository root rather than a file.
 * @hime5 y8.source-reference.no-path
 */
export const NO_PATH = "";

/**
 * Human-readable form of an accepted pointer, quoted in messages that reject a malformed one.
 * @hime5 y8.source-reference.grammar
 */
export const GRAMMAR =
  "`github:<owner>/<repo>[/<path>][#<symbol>]` or `npm:<package>[@<version>]`, where the path names a file or directory of the default branch and the symbol is a declared name such as `Config` or `Config.validate`, and the version is an exact version such as `1.2.3` or a dist-tag such as `latest`";

/** Explains why a pointer path is unusable when it has empty, dot or trailing segments. */
const pathProblem = (path: string): Option.Option<string> => {
  const segments = Str.split(path, SEPARATOR);
  return Option.liftPredicate(
    `The path ${path} has an empty, \`.\` or \`..\` segment or a trailing slash. Write the path from the repository root without a trailing slash.`,
    () =>
      pipe(
        segments,
        Arr.some((segment) => UNUSABLE_SEGMENT.test(segment)),
      ),
  );
};

/** Explains why a pointer target is unusable, such as a line anchor or an invalid declared name. */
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

/** Reports a pointer that names a declaration without the file that declares it. */
const pathlessSymbol = (
  path: Option.Option<string>,
  symbol: Option.Option<string>,
): Option.Option<string> =>
  Option.liftPredicate(
    "A symbol needs the file that declares it. Write github:<owner>/<repo>/<path>#<symbol>.",
    () => Option.isNone(path) && Option.isSome(symbol),
  );

/** Parses a github: pointer, failing with the first problem found in its path or symbol. */
const githubReference = (destination: string): Result.Result<Reference, string> => {
  const found = GITHUB_REFERENCE.exec(destination);
  const path = groupOf("path")(found);
  const symbol = groupOf("symbol")(found);
  const problem = pipe(
    path,
    Option.flatMap(pathProblem),
    Option.orElse(() => pipe(symbol, Option.flatMap(symbolProblem))),
    Option.orElse(() => pathlessSymbol(path, symbol)),
  );
  if (Option.isSome(problem)) {
    return Result.fail(problem.value);
  }
  return pipe(
    Option.all({ owner: groupOf("owner")(found), repo: groupOf("repo")(found) }),
    Option.map(({ owner, repo }): Reference => ({
      kind: "github",
      owner,
      repo,
      path: Option.getOrElse(path, () => NO_PATH),
      symbol,
      ref: Option.none(),
    })),
    Result.fromOption(() => `${destination} is not a repository path. Write ${GRAMMAR}.`),
  );
};

/** Explains why an npm version is neither an exact version nor a dist-tag. */
const versionProblem = (version: string): Option.Option<string> =>
  Option.liftPredicate(
    `@${version} is neither an exact version nor a dist-tag. Write a version such as @1.2.3 or a tag such as @latest.`,
    () => !EXACT_VERSION.test(version) && !DIST_TAG.test(version),
  );

/** Parses an npm: pointer, failing when its version is malformed. */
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

/**
 * Parses a github: or npm: link destination into a source pointer, or a message saying what is
 * wrong.
 */
export const parseReference = (destination: string): Result.Result<Reference, string> => {
  if (Option.contains(groupOf("scheme")(REFERENCE_SCHEME.exec(destination)), "npm")) {
    return npmReference(destination);
  }
  return githubReference(destination);
};

/** Renders a GitHub pointer as owner, repository, path and symbol text for messages. */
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

/** Renders an npm pointer as its package name and version for messages. */
const npmDescription = ({ name, version }: NpmReference): string =>
  Option.match(version, {
    onNone: () => `npm:${name}`,
    onSome: (found) => `npm:${name}@${found}`,
  });

/** Renders a source pointer as readable text for diagnostics. */
export const describeReference = (reference: Reference): string =>
  Match.value(reference).pipe(
    Match.discriminatorsExhaustive("kind")({
      github: githubDescription,
      npm: npmDescription,
    }),
  );

/**
 * Converts a github.com link to a branch into the equivalent github: pointer, skipping links pinned
 * to a commit.
 */
export const branchLinkReference = (destination: string): Option.Option<Reference> => {
  const found = BRANCH_LINK.exec(destination);
  const branch = pipe(
    groupOf("ref")(found),
    Option.filter((ref) => !COMMIT.test(ref)),
  );
  return pipe(
    Option.all({ owner: groupOf("owner")(found), repo: groupOf("repo")(found), ref: branch }),
    Option.map(({ owner, repo, ref }): Reference => ({
      kind: "github",
      owner,
      repo,
      path: Option.getOrElse(groupOf("path")(found), () => NO_PATH),
      symbol: Option.none(),
      ref: Option.some(ref),
    })),
  );
};

/**
 * Reads the source pointer a link destination names, whether written with a scheme or as a branch
 * URL.
 */
export const referenceOf = (destination: string): Option.Option<Reference> =>
  pipe(
    Option.liftPredicate(destination, (text) => REFERENCE_SCHEME.test(text)),
    Option.flatMap((text) => Result.getSuccess(parseReference(text))),
    Option.orElse(() => branchLinkReference(destination)),
  );

/** Gives the reason a github: or npm: link destination is malformed, if it is. */
export const referenceProblem = (destination: string): Option.Option<string> =>
  pipe(
    Option.liftPredicate(destination, (text) => REFERENCE_SCHEME.test(text)),
    Option.flatMap((text) =>
      Result.match(parseReference(text), {
        onFailure: Option.some,
        onSuccess: () => Option.none(),
      }),
    ),
  );
