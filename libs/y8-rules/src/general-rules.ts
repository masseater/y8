import { includesAny } from "@r_masseater/quinvaro";
import {
  characterAt,
  defineRule,
  descendants,
  destinationOf,
  internalDestinationOf,
  linksOf,
  localTargetOf,
  matchesAny,
  proseNodes,
  stringsOption,
  tag,
} from "@r_masseater/y8";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";

import { referenceProblem } from "./source-reference/index.ts";

type MarkdownNode = Parameters<typeof descendants>[0];

type Rule = Parameters<typeof defineRule>[0];

type RuleContext = Parameters<Parameters<typeof defineRule>[0]["create"]>[0];

type Fix = NonNullable<Parameters<RuleContext["report"]>[0]["fix"]>;

/** @hime5 y8-rules.general-rules.backslash */
const BACKSLASH = "\\";

/** @hime5 y8-rules.general-rules.next-line */
const NEXT_LINE = 1;

/** @hime5 y8-rules.general-rules.next-character */
const NEXT_CHARACTER = 1;

/** @hime5 y8-rules.general-rules.home-prefixes */
const HOME_PREFIXES: readonly string[] = ["/home/", "/Users/"];

/** @hime5 y8-rules.general-rules.windows-home */
const WINDOWS_HOME = ":\\Users\\";

/** @hime5 y8-rules.general-rules.path-openers */
const PATH_OPENERS = "`'\"(<[>=:,|;{";

/** @hime5 y8-rules.general-rules.scheme-end */
const SCHEME_END = "://";

/** @hime5 y8-rules.general-rules.file-scheme */
const FILE_SCHEME = "file";

/** @hime5 y8-rules.general-rules.url-symbols */
const URL_SYMBOLS = "-._~%!$&*+,;=:@/?#";

/** @hime5 y8-rules.general-rules.slash */
const SLASH = "/";

/** @hime5 y8-rules.general-rules.at-sign */
const AT_SIGN = "@";

/** @hime5 y8-rules.general-rules.dot */
const DOT = ".";

/** @hime5 y8-rules.general-rules.local-symbols */
const LOCAL_SYMBOLS = "._%+-";

/** @hime5 y8-rules.general-rules.domain-symbols */
const DOMAIN_SYMBOLS = "-.";

/** @hime5 y8-rules.general-rules.top-level-minimum */
const TOP_LEVEL_MINIMUM = 2;

/** @hime5 y8-rules.general-rules.file-extensions */
const FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  "avif",
  "bmp",
  "cjs",
  "css",
  "csv",
  "cts",
  "gif",
  "htm",
  "html",
  "ico",
  "jpeg",
  "jpg",
  "js",
  "json",
  "jsonc",
  "jsx",
  "lock",
  "mjs",
  "mts",
  "pdf",
  "png",
  "scss",
  "svg",
  "toml",
  "ts",
  "tsx",
  "txt",
  "wasm",
  "webp",
  "woff",
  "xml",
  "yaml",
  "yml",
]);

/** @hime5 y8-rules.general-rules.link-destination-start */
const LINK_DESTINATION_START = /^(?:!?\[)?[ \t\n]*\]\([ \t\n]*<?/u;

/** @hime5 y8-rules.general-rules.utf8 */
const UTF8 = new TextEncoder();

/** @hime5 y8-rules.general-rules.placeholder-words */
const PLACEHOLDER_WORDS: ReadonlySet<string> = new Set(["TODO", "FIXME", "TBD", "WIP"]);

/** @hime5 y8-rules.general-rules.placeholder-phrase */
const PLACEHOLDER_PHRASE: readonly string[] = ["coming", "soon"];

/** @hime5 y8-rules.general-rules.first */
const FIRST = 0;

/** @hime5 y8-rules.general-rules.word-segmenter */
const WORD_SEGMENTER = new Intl.Segmenter("en", { granularity: "word" });

/** @hime5 y8-rules.general-rules.default-allowed-emails */
const DEFAULT_ALLOWED_EMAILS: readonly string[] = ["git@github.com", "noreply@anthropic.com"];

const textFrom = (context: RuleContext, node: MarkdownNode, start: number): string =>
  context.textOf({ ...node, start });

const followsSlash = (context: RuleContext, node: MarkdownNode): boolean =>
  Str.startsWith(SLASH)(textFrom(context, node, Math.max(FIRST, node.start - NEXT_CHARACTER)));

const allowedEmails = stringsOption({ key: "allow", fallback: DEFAULT_ALLOWED_EMAILS });

const isBlank = (character: string): boolean => Str.isEmpty(Str.trim(character));

const isAsciiLetter = (character: string): boolean =>
  (character >= "a" && character <= "z") || (character >= "A" && character <= "Z");

const isAsciiDigit = (character: string): boolean => character >= "0" && character <= "9";

const isDomainCharacter = (character: string): boolean =>
  isAsciiLetter(character) || isAsciiDigit(character) || Str.includes(character)(DOMAIN_SYMBOLS);

const isLocalCharacter = (character: string): boolean =>
  isAsciiLetter(character) ||
  isAsciiDigit(character) ||
  character === "_" ||
  Str.includes(character)(LOCAL_SYMBOLS);

const isUrlCharacter = (character: string): boolean =>
  isAsciiLetter(character) || isAsciiDigit(character) || Str.includes(character)(URL_SYMBOLS);

const itemAt = (items: readonly string[], at: number): string =>
  pipe(
    Arr.get(items, at),
    Option.getOrElse(() => ""),
  );

const opensPath = (line: string, at: number): boolean => {
  const before = characterAt(line, at - NEXT_LINE);
  return at === FIRST || isBlank(before) || Str.includes(before)(PATH_OPENERS);
};

const homeAt = (line: string, at: number): boolean =>
  pipe(
    HOME_PREFIXES,
    Arr.some((prefix) => {
      if (!Str.startsWith(prefix, at)(line)) {
        return false;
      }
      const user = Str.slice(at + prefix.length)(line);
      const end = Arr.findFirstIndex(
        Str.split(user, ""),
        (character) => character === SLASH || isBlank(character),
      );
      return Option.exists(end, (index) => index > FIRST && characterAt(user, index) === SLASH);
    }),
  );

const windowsHomeAt = (line: string, at: number): boolean =>
  isAsciiLetter(characterAt(line, at)) && Str.startsWith(WINDOWS_HOME, at + NEXT_LINE)(line);

const endOfRun = (text: string, from: number, keep: (character: string) => boolean): number => {
  let end = from;
  while (end < text.length && keep(characterAt(text, end))) {
    end += NEXT_CHARACTER;
  }
  return end;
};

const outsideUrls = (line: string): readonly string[] => {
  const parts = Str.split(line, SCHEME_END);
  const afterSchemes = pipe(
    Arr.zip(parts, Arr.drop(parts, NEXT_CHARACTER)),
    Arr.map(([before, after]) => {
      if (Str.endsWith(FILE_SCHEME)(Str.toLowerCase(before))) {
        return after;
      }
      return Str.slice(endOfRun(after, FIRST, isUrlCharacter))(after);
    }),
  );
  return [Arr.headNonEmpty(parts), ...afterSchemes];
};

const hasHome = includesAny([...HOME_PREFIXES, WINDOWS_HOME]);

const opensHome = (text: string): boolean =>
  Arr.some(
    Arr.makeBy(text.length, (at) => at),
    (at) => opensPath(text, at) && (homeAt(text, at) || windowsHomeAt(text, at)),
  );

const hasLocalPath = (line: string): boolean =>
  hasHome(line) && pipe(outsideUrls(line), Arr.some(opensHome));

const startsHome = (text: string): boolean => homeAt(text, FIRST) || windowsHomeAt(text, FIRST);

const linesOpeningHome = (context: RuleContext): ReadonlySet<number> => {
  if (!hasHome(context.text)) {
    return new Set();
  }
  return pipe(
    descendants(context.root),
    Arr.filter((parent) => !followsSlash(context, parent)),
    Arr.flatMap((parent) =>
      pipe(
        Arr.head(parent.children),
        Option.filter(
          ({ type, start }) => type === tag().text && startsHome(textFrom(context, parent, start)),
        ),
        Option.map(({ start }) => context.positionOf(start).line),
        Option.toArray,
      ),
    ),
    (lines) => new Set(lines),
  );
};

const topLevelOf = (label: string): string =>
  Str.slice(FIRST, endOfRun(label, FIRST, isAsciiLetter))(label);

const isFileExtension = (domain: string): boolean =>
  pipe(
    Str.split(domain, DOT),
    Arr.last,
    Option.map(Str.toLowerCase),
    Option.exists((label) => FILE_EXTENSIONS.has(label)),
  );

const domainAtStart = (text: string): Option.Option<string> => {
  const labels = Str.split(Str.slice(FIRST, endOfRun(text, FIRST, isDomainCharacter))(text), DOT);
  return pipe(
    labels,
    Arr.takeWhile(Str.isNonEmpty),
    Arr.findLastIndex((label, at) => at > FIRST && topLevelOf(label).length >= TOP_LEVEL_MINIMUM),
    Option.map((at) => Arr.join([...Arr.take(labels, at), topLevelOf(itemAt(labels, at))], DOT)),
    Option.filter(Predicate.not(isFileExtension)),
  );
};

const localPartAtEnd = (text: string): string => {
  let start = text.length;
  while (start > FIRST && isLocalCharacter(characterAt(text, start - NEXT_CHARACTER))) {
    start -= NEXT_CHARACTER;
  }
  return Str.slice(start)(text);
};

const emailsIn = (text: string): readonly string[] => {
  const parts = Str.split(text, AT_SIGN);
  const [, found] = pipe(
    Arr.zip(parts, Arr.drop(parts, NEXT_CHARACTER)),
    Arr.mapAccum("", (used, [before, after]) => {
      const local = localPartAtEnd(Str.slice(used.length)(before));
      const domain = pipe(
        domainAtStart(after),
        Option.filter(() => Str.isNonEmpty(local)),
      );
      const email = pipe(
        domain,
        Option.map((name) => `${local}${AT_SIGN}${name}`),
      );
      return [Option.getOrElse(domain, () => ""), email];
    }),
  );
  return Arr.getSomes(found);
};

const wordsOf = (text: string): readonly string[] =>
  pipe(
    Arr.fromIterable(WORD_SEGMENTER.segment(text)),
    Arr.filter(({ isWordLike }) => isWordLike === true),
    Arr.map(({ segment }) => segment),
  );

const mayHoldWord = includesAny([...PLACEHOLDER_WORDS]);

const mayHoldPhrase = includesAny(PLACEHOLDER_PHRASE);

const hasPlaceholder = (text: string): boolean => {
  if (!mayHoldWord(text) && !mayHoldPhrase(Str.toLowerCase(text))) {
    return false;
  }
  const words = wordsOf(text);
  return (
    pipe(
      words,
      Arr.some((word) => PLACEHOLDER_WORDS.has(word)),
    ) ||
    pipe(
      Arr.makeBy(words.length, (at) => at),
      Arr.some((at) =>
        pipe(
          PLACEHOLDER_PHRASE,
          Arr.every((word, offset) => Str.toLowerCase(itemAt(words, at + offset)) === word),
        ),
      ),
    )
  );
};

/** @hime5 y8-rules.general-rules.link-target-exists */
export const linkTargetExists: Rule = defineRule({
  meta: {
    description: "A relative link or image points to a file in the repository",
    readsOtherFiles: true,
  },
  create: (context) => ({
    document: (): void => {
      for (const node of linksOf(context)) {
        for (const target of Option.toArray(localTargetOf(context)(node))) {
          if (!context.exists(target)) {
            context.report({ node, message: `Link target ${target} does not exist` });
          }
        }
      }
    },
  }),
});

/** @hime5 y8-rules.general-rules.source-reference */
export const sourceReference: Rule = defineRule({
  meta: {
    description:
      "A github: or npm: link is written as github:<owner>/<repo>[/<path>][#<symbol>] or npm:<package>[@<version>]",
  },
  create: (context) => ({
    document: (): void => {
      for (const node of linksOf(context)) {
        const problem = pipe(destinationOf(node), Option.flatMap(referenceProblem));
        for (const message of Option.toArray(problem)) {
          context.report({ node, message });
        }
      }
    },
  }),
});

const hasBackslash = (node: MarkdownNode): boolean =>
  pipe(internalDestinationOf(node), Option.exists(Str.includes(BACKSLASH)));

const byteLength = (text: string): number => UTF8.encode(text).length;

const textEndOf = (node: MarkdownNode): number =>
  pipe(
    Arr.last(node.children),
    Option.match({
      onNone: () => node.start,
      onSome: ({ end }) => end,
    }),
  );

const forwardSlashed = (context: RuleContext, node: MarkdownNode): Option.Option<Fix> => {
  const textEnd = textEndOf(node);
  const rest = textFrom(context, node, textEnd);
  return Option.gen(function* fix() {
    const destination = yield* internalDestinationOf(node);
    const [opening] = yield* Str.match(LINK_DESTINATION_START)(rest);
    yield* Option.liftPredicate(rest, Str.startsWith(destination, opening.length));
    const start = textEnd + byteLength(opening);
    return {
      start,
      end: start + byteLength(destination),
      text: Str.replaceAll(BACKSLASH, SLASH)(destination),
    };
  });
};

/** @hime5 y8-rules.general-rules.link-forward-slash */
export const linkForwardSlash: Rule = defineRule({
  meta: { description: "Link paths use forward slashes" },
  create: (context) => ({
    document: (): void => {
      for (const node of pipe(linksOf(context), Arr.filter(hasBackslash))) {
        const message = String.raw`Use / instead of \ in link paths`;
        const fix = pipe(
          forwardSlashed(context, node),
          Option.match({ onNone: () => ({}), onSome: (edit) => ({ fix: edit }) }),
        );
        context.report({ node, message, ...fix });
      }
    },
  }),
});

/** @hime5 y8-rules.general-rules.no-local-path */
export const noLocalPath: Rule = defineRule({
  meta: { description: "No absolute path from a personal machine" },
  create: (context) => ({
    document: (): void => {
      const opened = linesOpeningHome(context);
      for (const [index, line] of context.lines.entries()) {
        if (opened.has(index + NEXT_LINE) || hasLocalPath(line)) {
          context.report({
            line: index + NEXT_LINE,
            message: "Absolute path from a personal machine; use a path relative to the repository",
          });
        }
      }
    },
  }),
});

/** @hime5 y8-rules.general-rules.no-email */
export const noEmail: Rule = defineRule({
  meta: { description: "No email addresses" },
  create: (context) => ({
    document: (): void => {
      const isAllowed = matchesAny(allowedEmails(context));
      for (const [index, line] of context.lines.entries()) {
        const found = pipe(emailsIn(line), Arr.filter(Predicate.not(isAllowed)));
        for (const email of found) {
          context.report({
            line: index + NEXT_LINE,
            message: `Email address ${email}; refer to the person another way`,
          });
        }
      }
    },
  }),
});

/** @hime5 y8-rules.general-rules.no-placeholder */
export const noPlaceholder: Rule = defineRule({
  meta: { description: "No TODO, FIXME, TBD, WIP or coming soon outside code" },
  create: (context) => ({
    document: (): void => {
      const found = pipe(
        proseNodes(context),
        Arr.filter((node) => hasPlaceholder(context.textOf(node))),
      );
      for (const node of found) {
        context.report({ node, message: "Placeholder text; open an issue for unfinished work" });
      }
    },
  }),
});
