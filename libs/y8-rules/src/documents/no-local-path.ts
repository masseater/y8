import { includesAny } from "@r_masseater/quinvaro";
import { defineRule, descendants, tag } from "@r_masseater/y8";
import { Array as Arr, Number as Num, Option, String as Str, pipe } from "effect";

import { PATH_SEPARATOR } from "#/path-separator.ts";
import type { MarkdownNode, Rule, RuleContext } from "#/y8-types.ts";

import { isAsciiAlphanumeric, isAsciiLetter, leadingRun } from "./characters.ts";

/** @hime5 y8-rules.no-local-path.home-prefixes */
const HOME_PREFIXES: readonly string[] = ["/home/", "/Users/"];

/** @hime5 y8-rules.no-local-path.windows-home */
const WINDOWS_HOME = ":\\Users\\";

/** @hime5 y8-rules.no-local-path.path-openers */
const PATH_OPENERS = "`'\"(<[>=:,|;{";

/** @hime5 y8-rules.no-local-path.scheme-end */
const SCHEME_END = "://";

/** @hime5 y8-rules.no-local-path.file-url-start */
const FILE_URL_START = "file://";

/** @hime5 y8-rules.no-local-path.url-symbols */
const URL_SYMBOLS = "-._~%!$&*+,;=:@/?#";

/** @hime5 y8-rules.no-local-path.text-start */
const TEXT_START = 0;

const textFrom = (context: RuleContext, node: MarkdownNode, start: number): string =>
  context.textOf({ start, end: node.end });

const followsSlash = (context: RuleContext, node: MarkdownNode): boolean => {
  const before = Math.max(TEXT_START, Num.decrement(node.start));
  return Str.startsWith(PATH_SEPARATOR)(textFrom(context, node, before));
};

const isBlank = (character: string): boolean => Str.isEmpty(Str.trim(character));

const isUrlCharacter = (character: string): boolean =>
  isAsciiAlphanumeric(character) || Str.includes(character)(URL_SYMBOLS);

const isNameCharacter = (character: string): boolean =>
  character !== PATH_SEPARATOR && !isBlank(character);

const isPathOpener = (character: string): boolean =>
  isBlank(character) || Str.includes(character)(PATH_OPENERS);

const opensPath = (line: string, at: number): boolean =>
  at === TEXT_START || pipe(line, Str.charAt(Num.decrement(at)), Option.exists(isPathOpener));

const homeAt = (line: string, at: number): boolean =>
  pipe(
    HOME_PREFIXES,
    Arr.some((prefix) => {
      if (!Str.startsWith(prefix, at)(line)) {
        return false;
      }
      const inHomes = Str.slice(at + prefix.length)(line);
      const user = leadingRun(isNameCharacter)(inHomes);
      return Str.isNonEmpty(user) && Str.startsWith(PATH_SEPARATOR, user.length)(inHomes);
    }),
  );

const windowsHomeAt = (line: string, at: number): boolean =>
  pipe(line, Str.charAt(at), Option.exists(isAsciiLetter)) &&
  Str.startsWith(WINDOWS_HOME, Num.increment(at))(line);

const outsideUrls = (line: string): readonly string[] => {
  const parts = Str.split(line, SCHEME_END);
  const afterSchemes = pipe(
    Arr.zip(parts, Arr.tailNonEmpty(parts)),
    Arr.map(([before, after]) => {
      if (Str.endsWith(FILE_URL_START)(`${Str.toLowerCase(before)}${SCHEME_END}`)) {
        return after;
      }
      return Str.slice(leadingRun(isUrlCharacter)(after).length)(after);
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

const startsHome = (text: string): boolean =>
  homeAt(text, TEXT_START) || windowsHomeAt(text, TEXT_START);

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

/** @hime5 y8-rules.no-local-path.rule */
export const noLocalPath: Rule = defineRule({
  meta: { description: "No absolute path from a personal machine" },
  create: (context) => ({
    document: (): void => {
      const opened = linesOpeningHome(context);
      for (const [index, line] of context.lines.entries()) {
        const number = Num.increment(index);
        if (opened.has(number) || hasLocalPath(line)) {
          context.report({
            line: number,
            message: "Absolute path from a personal machine; use a path relative to the repository",
          });
        }
      }
    },
  }),
});
