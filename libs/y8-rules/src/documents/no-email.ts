import { JSON_EXTENSION, SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { defineRule, matchesAny } from "@r_masseater/y8";
import { Array as Arr, Number as Num, Option, Predicate, String as Str, pipe } from "effect";

import type { Rule } from "#/y8-types.ts";

import { isAsciiAlphanumeric, isAsciiLetter, leadingRun } from "./characters.ts";

/** @hime5 y8-rules.no-email.at-sign */
const AT_SIGN = "@";

/** @hime5 y8-rules.no-email.dot */
const DOT = ".";

/** @hime5 y8-rules.no-email.local-symbols */
const LOCAL_SYMBOLS = "._%+-";

/** @hime5 y8-rules.no-email.domain-symbols */
const DOMAIN_SYMBOLS = "-.";

/** @hime5 y8-rules.no-email.top-level-minimum */
const TOP_LEVEL_MINIMUM = 2;

/** @hime5 y8-rules.no-email.file-extensions */
const FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  ...SCRIPT_EXTENSIONS,
  JSON_EXTENSION,
  ".avif",
  ".bmp",
  ".css",
  ".csv",
  ".gif",
  ".htm",
  ".html",
  ".ico",
  ".jpeg",
  ".jpg",
  ".jsonc",
  ".lock",
  ".pdf",
  ".png",
  ".scss",
  ".svg",
  ".toml",
  ".txt",
  ".wasm",
  ".webp",
  ".woff",
  ".xml",
  ".yaml",
  ".yml",
]);

/** @hime5 y8-rules.no-email.service-addresses */
const SERVICE_ADDRESSES: readonly string[] = ["git@github.com", "noreply@anthropic.com"];

/** @hime5 y8-rules.no-email.first-label */
const FIRST_LABEL = 0;

const isDomainCharacter = (character: string): boolean =>
  isAsciiAlphanumeric(character) || Str.includes(character)(DOMAIN_SYMBOLS);

const isLocalCharacter = (character: string): boolean =>
  isAsciiAlphanumeric(character) || Str.includes(character)(LOCAL_SYMBOLS);

const topLevelOf = leadingRun(isAsciiLetter);

const isFileExtension = (domain: string): boolean =>
  pipe(
    Str.split(domain, DOT),
    Arr.last,
    Option.map(Str.toLowerCase),
    Option.exists((label) => FILE_EXTENSIONS.has(`${DOT}${label}`)),
  );

const domainAtStart = (text: string): Option.Option<string> => {
  const labels = pipe(
    Str.split(leadingRun(isDomainCharacter)(text), DOT),
    Arr.takeWhile(Str.isNonEmpty),
  );
  const nameUpTo = (at: number): Option.Option<string> =>
    pipe(
      Arr.get(labels, at),
      Option.map((label) => Arr.join([...Arr.take(labels, at), topLevelOf(label)], DOT)),
    );
  return pipe(
    labels,
    Arr.findLastIndex(
      (label, at) => at > FIRST_LABEL && topLevelOf(label).length >= TOP_LEVEL_MINIMUM,
    ),
    Option.flatMap(nameUpTo),
    Option.filter(Predicate.not(isFileExtension)),
  );
};

const localPartAtEnd = (text: string): string =>
  pipe(
    Str.split(text, ""),
    Arr.reverse,
    Arr.takeWhile(isLocalCharacter),
    Arr.reverse,
    Arr.join(""),
  );

const emailsIn = (text: string): readonly string[] => {
  const parts = Str.split(text, AT_SIGN);
  const [, found] = pipe(
    Arr.zip(parts, Arr.tailNonEmpty(parts)),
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

const isServiceAddress = matchesAny(SERVICE_ADDRESSES);

/** @hime5 y8-rules.no-email.rule */
export const noEmail: Rule = defineRule({
  meta: { description: "No email addresses" },
  create: (context) => ({
    document: (): void => {
      for (const [index, line] of context.lines.entries()) {
        const found = pipe(emailsIn(line), Arr.filter(Predicate.not(isServiceAddress)));
        for (const email of found) {
          context.report({
            line: Num.increment(index),
            message: `Email address ${email}; refer to the person another way`,
          });
        }
      }
    },
  }),
});
