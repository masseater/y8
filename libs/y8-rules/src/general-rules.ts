import {
  characterAt,
  defineRule,
  destinationOf,
  internalDestinationOf,
  linksOf,
  localTargetOf,
  proseNodes,
  stringsOption,
} from "@r_masseater/y8";
import type { descendants } from "@r_masseater/y8";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { referenceProblem } from "./source-reference.ts";

type MarkdownNode = Parameters<typeof descendants>[0];

type Rule = Parameters<typeof defineRule>[0];

/** @hime5 y8-rules.general-rules.backslash */
const BACKSLASH = "\\";

/** @hime5 y8-rules.general-rules.next-line */
const NEXT_LINE = 1;

/** @hime5 y8-rules.general-rules.home-prefixes */
const HOME_PREFIXES: readonly string[] = ["/home/", "/Users/"];

/** @hime5 y8-rules.general-rules.windows-home */
const WINDOWS_HOME = ":\\Users\\";

/** @hime5 y8-rules.general-rules.path-openers */
const PATH_OPENERS = "`'\"(<[";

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

const hasLocalPath = (line: string): boolean =>
  Arr.some(
    Arr.makeBy(line.length, (at) => at),
    (at) => opensPath(line, at) && (homeAt(line, at) || windowsHomeAt(line, at)),
  );

const runWhile = (characters: readonly string[], keep: (character: string) => boolean): number =>
  pipe(
    Arr.findFirstIndex(characters, (character) => !keep(character)),
    Option.getOrElse(() => characters.length),
  );

const topLevelOf = (label: string): string =>
  Str.slice(FIRST, runWhile(Str.split(label, ""), isAsciiLetter))(label);

const domainIn = (run: string): Option.Option<string> => {
  const labels = Str.split(run, DOT);
  return pipe(
    Arr.makeBy(labels.length, (at) => at),
    Arr.reverse,
    Arr.findFirst(
      (at) =>
        at > FIRST &&
        Arr.every(Arr.take(labels, at), Str.isNonEmpty) &&
        topLevelOf(itemAt(labels, at)).length >= TOP_LEVEL_MINIMUM,
    ),
    Option.map((at) => Arr.join([...Arr.take(labels, at), topLevelOf(itemAt(labels, at))], DOT)),
  );
};

/** @hime5 y8-rules.general-rules.found-email */
interface FoundEmail {
  readonly email: string;
  readonly end: number;
}

const emailAt = (text: string, from: number, at: number): Option.Option<FoundEmail> => {
  const before = Arr.reverse(Str.split(Str.slice(from, at)(text), ""));
  const kept = Arr.take(before, runWhile(before, isLocalCharacter));
  const local = Arr.join(Arr.reverse(kept), "");
  const after = Str.split(Str.slice(at + AT_SIGN.length)(text), "");
  const run = Arr.join(Arr.take(after, runWhile(after, isDomainCharacter)), "");
  return pipe(
    domainIn(run),
    Option.filter(() => Str.isNonEmpty(local)),
    Option.map((domain) => ({
      email: `${local}${AT_SIGN}${domain}`,
      end: at + AT_SIGN.length + domain.length,
    })),
  );
};

const emailsFrom = (text: string, from: number): readonly string[] => {
  const sign = pipe(Str.slice(from)(text), Str.indexOf(AT_SIGN));
  return Option.match(sign, {
    onNone: () => [],
    onSome: (offset) => {
      const at = from + offset;
      return Option.match(emailAt(text, from, at), {
        onNone: () => emailsFrom(text, at + AT_SIGN.length),
        onSome: ({ email, end }) => Arr.prepend(emailsFrom(text, end), email),
      });
    },
  });
};

const wordsOf = (text: string): readonly string[] =>
  pipe(
    Arr.fromIterable(WORD_SEGMENTER.segment(text)),
    Arr.filter(({ isWordLike }) => isWordLike === true),
    Arr.map(({ segment }) => segment),
  );

const hasPlaceholder = (text: string): boolean => {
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
          Arr.every((word, offset) => itemAt(words, at + offset) === word),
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
  meta: { description: "A github: or npm: link is written in the form msch refs can look up" },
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

const forwardSlashed = (node: MarkdownNode, written: string): Option.Option<string> =>
  pipe(
    internalDestinationOf(node),
    Option.map((destination) => `](${destination}`),
    Option.filter((target) => Str.includes(target)(written)),
    Option.map((target) =>
      Arr.join(Str.split(target)(written), Str.replaceAll(BACKSLASH, SLASH)(target)),
    ),
  );

/** @hime5 y8-rules.general-rules.link-forward-slash */
export const linkForwardSlash: Rule = defineRule({
  meta: { description: "Link paths use forward slashes" },
  create: (context) => ({
    document: (): void => {
      for (const node of pipe(linksOf(context), Arr.filter(hasBackslash))) {
        const message = String.raw`Use / instead of \ in link paths`;
        const { start, end } = node;
        const written = context.textOf(node);
        const fix = pipe(
          forwardSlashed(node, written),
          Option.map((text) => ({ fix: { start, end, text } })),
          Option.getOrElse(() => ({})),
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
      for (const [index, line] of context.lines.entries()) {
        if (hasLocalPath(line)) {
          context.report({
            line: index + NEXT_LINE,
            message: "Absolute path from a personal machine; use a path relative to the repository",
          });
        }
      }
    },
  }),
});

const emailsIn = (text: string): readonly string[] => emailsFrom(text, FIRST);

/** @hime5 y8-rules.general-rules.no-email */
export const noEmail: Rule = defineRule({
  meta: { description: "No email addresses" },
  create: (context) => ({
    document: (): void => {
      const allowed = allowedEmails(context);
      for (const [index, line] of context.lines.entries()) {
        const found = pipe(
          emailsIn(line),
          Arr.filter((email) => !Arr.contains(allowed, Str.toLowerCase(email))),
        );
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
