import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { array, constantFrom, oneof, record, string } from "fast-check";

import { describeReference, referenceOf, referenceProblem } from "./index.ts";

/** @hime5 y8-rules.test.source-reference.runs */
const RUNS = 500;

/** @hime5 y8-rules.test.source-reference.line-mark */
const LINE_MARK = "L";

/** @hime5 y8-rules.test.source-reference.most-line-numbers */
const MOST_LINE_NUMBERS = 2;

/** @hime5 y8-rules.test.source-reference.unusable-weight */
const UNUSABLE_WEIGHT = 1;

/** @hime5 y8-rules.test.source-reference.release-parts */
const RELEASE_PARTS = 3;

/** @hime5 y8-rules.test.source-reference.usable-weight */
const USABLE_WEIGHT = 4;

/** @hime5 y8-rules.test.source-reference.commit-length */
const COMMIT_LENGTH = 40;

/** @hime5 y8-rules.test.source-reference.first-seed */
const FIRST_SEED = 1;

/** @hime5 y8-rules.test.source-reference.at-most-one */
const AT_MOST_ONE = { maxLength: 1 };

/** @hime5 y8-rules.test.source-reference.path-length */
const PATH_LENGTH = { maxLength: 4 };

/** @hime5 y8-rules.test.source-reference.text-length */
const TEXT_LENGTH = { minLength: 1, maxLength: 8 };

/** @hime5 y8-rules.test.source-reference.authority */
const AUTHORITY =
  "The grammar that docs/source-reference prints with its finding: github:<owner>/<repo>[/<path>][#<symbol>] and npm:<package>[@<version>].";

/** @hime5 y8-rules.test.source-reference.answer */
const ANSWER = "answer";

/** @hime5 y8-rules.test.source-reference.no-answer */
const NO_ANSWER = "neither a reference nor a problem";

/** @hime5 y8-rules.test.source-reference.digits */
const DIGITS = "0123456789";

/** @hime5 y8-rules.test.source-reference.lower-letters */
const LOWER_LETTERS = "abcdefghijklmnopqrstuvwxyz";

/** @hime5 y8-rules.test.source-reference.letters */
const LETTERS = `${LOWER_LETTERS}${Str.toUpperCase(LOWER_LETTERS)}`;

/** @hime5 y8-rules.test.source-reference.reason */
const REASON = {
  repository: "not a repository path",
  path: "trailing slash",
  line: "line number",
  name: "not a declared name",
  file: "needs the file",
  package: "not a package name",
  version: "neither an exact version nor a dist-tag",
} as const;

const madeOf =
  (characters: string) =>
  (text: string): boolean =>
    pipe(
      Str.split(text, ""),
      Arr.every((character) => Str.includes(character)(characters)),
    );

const startsIn =
  (characters: string) =>
  (text: string): boolean =>
    pipe(
      Arr.head(Str.split(text, "")),
      Option.exists((first) => Str.isNonEmpty(first) && Str.includes(first)(characters)),
    );

const answerIn = (observations: readonly Observation[]): unknown =>
  pipe(
    observations,
    Arr.findFirst(({ checkpoint }) => checkpoint === ANSWER),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

const judged = (observations: readonly Observation[], law: string, expected: unknown): Verdict =>
  differs(ANSWER, law, answerIn(observations), expected) ?? pass;

const reasonIn = (message: string): string =>
  pipe(
    Rec.values(REASON),
    Arr.findFirst((reason) => Str.includes(reason)(message)),
    Option.getOrElse(() => message),
  );

const answerTo = (destination: string): string =>
  pipe(
    Option.map(referenceOf(destination), describeReference),
    Option.orElse(() => Option.map(referenceProblem(destination), reasonIn)),
    Option.getOrElse(() => NO_ANSWER),
  );

const after = (marker: string, parts: readonly string[]): string =>
  pipe(
    parts,
    Arr.map((part) => `${marker}${part}`),
    Arr.join(""),
  );

/** @hime5 y8-rules.test.source-reference.refusal */
type Refusal = readonly [holds: boolean, reason: string];

const firstRefusal = (refusals: readonly Refusal[]): Option.Option<string> =>
  pipe(
    refusals,
    Arr.findFirst(([holds]) => holds),
    Option.map(([, reason]) => reason),
  );

/** @hime5 y8-rules.test.source-reference.unusable */
const UNUSABLE = ["", ".", ".."] as const;

const percentEncoded = (name: string): string =>
  pipe(encodeURIComponent(name), Str.replaceAll(".", "%2E"));

/** @hime5 y8-rules.test.source-reference.spelling */
const spelling = constantFrom((name: string): string => name, encodeURIComponent, percentEncoded);

/** @hime5 y8-rules.test.source-reference.segment */
const segment = record({
  name: constantFrom("src", "a.ts", "...", ".github", "日本語.md", "a b.md", "100%.md", "a%2Fb"),
  spell: spelling,
});

/** @hime5 y8-rules.test.source-reference.any-segment */
const anySegment = oneof(
  { weight: USABLE_WEIGHT, arbitrary: segment },
  {
    weight: UNUSABLE_WEIGHT,
    arbitrary: record({ name: constantFrom(...UNUSABLE), spell: spelling }),
  },
);

/** @hime5 y8-rules.test.source-reference.spelled */
interface Spelled {
  readonly name: string;
  readonly spell: (name: string) => string;
}

const namesOf: (segments: readonly Spelled[]) => readonly string[] = Arr.map(({ name }) => name);

const writtenOf: (segments: readonly Spelled[]) => readonly string[] = Arr.map(({ name, spell }) =>
  spell(name),
);

/** @hime5 y8-rules.test.source-reference.symbol-character */
const symbolCharacter = constantFrom("L", "a", "Z", "$", "_", "1", "0", "-", ".", "#");

/** @hime5 y8-rules.test.source-reference.symbol */
const symbol = oneof(
  string({ ...TEXT_LENGTH, unit: symbolCharacter }),
  constantFrom(
    "",
    "Config",
    "Config.validate",
    "Config.1",
    "L",
    "L10",
    "L10-L20",
    "L10-20",
    "Lx1",
    "L1L",
  ),
);

const isFilledWith =
  (characters: string) =>
  (text: string): boolean =>
    text !== "" && madeOf(characters)(text);

const isLineNumber = (text: string): boolean => {
  const ends = Str.split(text, "-");
  const numbered = pipe(
    ends,
    Arr.every(
      (end) =>
        Str.startsWith(LINE_MARK)(end) && isFilledWith(DIGITS)(Str.slice(LINE_MARK.length)(end)),
    ),
  );
  return numbered && ends.length <= MOST_LINE_NUMBERS;
};

const isDeclaredName = (text: string): boolean =>
  pipe(
    Str.split(text, "."),
    Arr.every((part) => startsIn(`${LETTERS}_$`)(part) && madeOf(`${LETTERS}${DIGITS}_$`)(part)),
  );

const isUnusable = (text: string): boolean =>
  pipe(
    UNUSABLE,
    Arr.some((unusable) => unusable === text),
  );

const isOwner = (name: string): boolean =>
  isFilledWith(`${LETTERS}${DIGITS}-`)(name) &&
  !Str.startsWith("-")(name) &&
  !Str.endsWith("-")(name);

const isRepository = (name: string): boolean =>
  isFilledWith(`${LETTERS}${DIGITS}_.-`)(name) && !isUnusable(name);

oracleProperty({
  id: "y8-rules.source-reference.github",
  owns: [
    "src/source-reference/source-reference.ts#referenceOf",
    "src/source-reference/source-reference.ts#referenceProblem",
    "src/source-reference/source-reference.ts#describeReference",
  ],
  law: {
    statement:
      "A github: destination is read into its owner, repository, path and symbol, and described with each segment of its path decoded once, exactly when its owner is letters, digits and inner hyphens, its repository is letters, digits, _, . and - but not . or .., no segment of its path is empty, . or .., its symbol is a declared name and a symbol has a path before it. Otherwise the message names the first of these that fails.",
    authority: AUTHORITY,
    limits: "Owners and repositories come from a list of names.",
  },
  histories: {
    arbitrary: record({
      owner: constantFrom(
        "o",
        "owner",
        "r-masseater",
        "0x",
        "-o",
        "o-",
        "a.b",
        "a_b",
        "a b",
        "é0",
        "",
      ),
      repo: constantFrom(
        "r",
        "repo",
        "masseater.dev",
        "a_b-c",
        ".github",
        ".",
        "..",
        "a b",
        "r!",
        "!r",
      ),
      segments: array(anySegment, PATH_LENGTH),
      symbols: array(symbol, AT_MOST_ONE),
    }),
    runs: RUNS,
    fixedSeeds: [FIRST_SEED],
  },
  model: ({ owner, repo, segments, symbols }) => {
    const names = namesOf(segments);
    const path = after("/", names);
    const refusal = firstRefusal([
      [!isOwner(owner) || !isRepository(repo), REASON.repository],
      [pipe(names, Arr.some(isUnusable)), REASON.path],
      [pipe(symbols, Arr.some(isLineNumber)), REASON.line],
      [!pipe(symbols, Arr.every(isDeclaredName)), REASON.name],
      [symbols.length > segments.length, REASON.file],
    ]);
    return Option.getOrElse(refusal, () => `github:${owner}/${repo}${path}${after("#", symbols)}`);
  },
  driver: ({ owner, repo, segments, symbols }, observe) => {
    const place = Arr.join([owner, repo, ...writtenOf(segments)], "/");
    observe(ANSWER, answerTo(`github:${Arr.join([place, ...symbols], "#")}`));
  },
  check: (_plan, observations, expected) => judged(observations, "github reference", expected),
});

/** @hime5 y8-rules.test.source-reference.scope */
const scope = constantFrom("@acme/", "@r_masseater/", "@0x/");

/** @hime5 y8-rules.test.source-reference.package-character */
const packageCharacter = constantFrom("a", "z", "0", ".", "_", "-", "~", "A", "/");

/** @hime5 y8-rules.test.source-reference.package-name */
const packageName = oneof(
  constantFrom("effect", "pulldown-cmark", "a.b_c", "7zip"),
  string({ ...TEXT_LENGTH, unit: packageCharacter }),
);

/** @hime5 y8-rules.test.source-reference.version-character */
const versionCharacter = constantFrom("1", "0", ".", "-", "+", "a", "B", "^", "_");

/** @hime5 y8-rules.test.source-reference.version */
const version = oneof(
  constantFrom(
    "4.0.0-beta.9",
    "0.64.1",
    "10.20.30",
    "latest",
    "next",
    "1.2.3+build.5",
    "^4",
    ">=4.0.0",
    "4",
  ),
  constantFrom("", " ", "1.2.3 beta", "latest "),
  string({ ...TEXT_LENGTH, unit: versionCharacter }),
);

const isPackageName = (name: string): boolean =>
  startsIn(`${LOWER_LETTERS}${DIGITS}~-`)(name) && madeOf(`${LOWER_LETTERS}${DIGITS}._~-`)(name);

const splitOnce = (text: string, marker: string): readonly string[] =>
  pipe(
    Str.indexOf(text, marker),
    Option.match({
      onNone: () => [text],
      onSome: (at) => [Str.takeLeft(at)(text), Str.slice(at + marker.length)(text)],
    }),
  );

const isExactVersion = (text: string): boolean => {
  const [release = "", ...build] = splitOnce(text, "+");
  const [core = "", ...prerelease] = splitOnce(release, "-");
  const numbers = Str.split(core, ".");
  const labelled = pipe(
    [...prerelease, ...build],
    Arr.every(isFilledWith(`${LETTERS}${DIGITS}.-`)),
  );
  const numbered = pipe(numbers, Arr.every(isFilledWith(DIGITS)));
  return labelled && numbered && numbers.length === RELEASE_PARTS;
};

const isDistTag = (text: string): boolean =>
  startsIn(LETTERS)(text) && madeOf(`${LETTERS}${DIGITS}_.-`)(text);

oracleProperty({
  id: "y8-rules.source-reference.npm",
  owns: [
    "src/source-reference/source-reference.ts#referenceOf",
    "src/source-reference/source-reference.ts#referenceProblem",
    "src/source-reference/source-reference.ts#describeReference",
  ],
  law: {
    statement:
      "An npm: destination is read into its package name and version, and written the same again, exactly when the name is a package name and the version, if there is one, is an exact version or a dist-tag.",
    authority: AUTHORITY,
    limits: "Names and versions are short.",
  },
  histories: {
    arbitrary: record({
      scopes: array(scope, AT_MOST_ONE),
      name: packageName,
      versions: array(version, AT_MOST_ONE),
    }),
    runs: RUNS,
    fixedSeeds: [FIRST_SEED],
  },
  model: ({ scopes, name, versions }) => {
    const accepted = pipe(
      versions,
      Arr.every((text) => isExactVersion(text) || isDistTag(text)),
    );
    const refusal = firstRefusal([
      [!isPackageName(name), REASON.package],
      [!accepted, REASON.version],
    ]);
    return Option.getOrElse(
      refusal,
      () => `npm:${after("", scopes)}${name}${after("@", versions)}`,
    );
  },
  driver: ({ scopes, name, versions }, observe) => {
    const place = Arr.join([...scopes, name], "");
    observe(ANSWER, answerTo(`npm:${Arr.join([place, ...versions], "@")}`));
  },
  check: (_plan, observations, expected) => judged(observations, "npm reference", expected),
});

/** @hime5 y8-rules.test.source-reference.hexadecimal */
const hexadecimal = constantFrom(...Str.split(`${DIGITS}abcdef`, ""));

/** @hime5 y8-rules.test.source-reference.longer-after */
const LONGER_AFTER = `${Str.repeat(COMMIT_LENGTH)("a")}-fix`;

/** @hime5 y8-rules.test.source-reference.longer-before */
const LONGER_BEFORE = `fix-${Str.repeat(COMMIT_LENGTH)("a")}`;

/** @hime5 y8-rules.test.source-reference.ref */
const ref = record({
  name: oneof(
    constantFrom("main", "v1.2", "機能", "100%", "a%2Fb", LONGER_AFTER, LONGER_BEFORE),
    string({ minLength: COMMIT_LENGTH, maxLength: COMMIT_LENGTH, unit: hexadecimal }),
  ),
  spell: spelling,
});

/** @hime5 y8-rules.test.source-reference.github */
const GITHUB = "https://github.com";

oracleProperty({
  id: "y8-rules.source-reference.branch-link",
  owns: ["src/source-reference/source-reference.ts#referenceOf"],
  law: {
    statement:
      "An https link to a file or directory of github.com is read as a reference on its branch exactly when it names a branch and not a commit, without the slash at its end and its fragment, with its branch and each segment of its path decoded once.",
    authority: AUTHORITY,
    limits: "Branches hold no slash, because the link does not say where the branch ends.",
  },
  histories: {
    arbitrary: record({
      origin: constantFrom(GITHUB, GITHUB, "http://github.com", "https://gitlab.com"),
      kind: constantFrom("tree", "blob", "pull", "commit"),
      ref,
      segments: array(segment, PATH_LENGTH),
      ending: constantFrom("", "/", "#L10", "/#readme"),
    }),
    runs: RUNS,
    fixedSeeds: [FIRST_SEED],
  },
  model: (plan) => {
    const isFile = plan.kind === "tree" || plan.kind === "blob";
    return pipe(
      [`github:o/r${after("/", namesOf(plan.segments))} on ${plan.ref.name}`],
      Arr.filter(() => plan.origin === GITHUB && isFile && plan.ref.name.length !== COMMIT_LENGTH),
    );
  },
  driver: (plan, observe) => {
    const path = Arr.join(
      [plan.origin, "o/r", plan.kind, ...writtenOf([plan.ref, ...plan.segments])],
      "/",
    );
    const found = Option.map(referenceOf(`${path}${plan.ending}`), describeReference);
    observe(ANSWER, Option.toArray(found));
  },
  check: (_plan, observations, expected) => judged(observations, "branch link", expected),
});
