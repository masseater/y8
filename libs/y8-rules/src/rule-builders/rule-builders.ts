import { defineRule, proseNodes, subHeadingsOf, titleOf } from "@r_masseater/y8";
import { Array as Arr, Effect, Number as Num, Option, Schema, String as Str, pipe } from "effect";

import { FIRST_LINE } from "#/first-line.ts";
import type { Rule, RuleContext } from "#/y8-types.ts";

/** @hime5 y8-rules.rule-builders.shouting */
const SHOUTING = /\b(?:MUST|CRITICAL|MANDATORY|IMPORTANT)\b/u;

/** @hime5 y8-rules.rule-builders.expiring */
const EXPIRING =
  /\b(?:as of|currently|until (?:january|february|march|april|may|june|july|august|september|october|november|december|\d{4}))\b|\b(?:january|february|march|april|may|june|july|august|september|october|november|december) \d{4}\b|\b\d{4}-\d{2}-\d{2}\b|\d{4}年\d{1,2}月|現時点|現在のところ/iu;

/** @hime5 y8-rules.rule-builders.banned-heading */
interface BannedHeading {
  readonly pattern: RegExp;
  readonly description: string;
  readonly message: string;
}

export const bannedHeading = ({ pattern, description, message }: BannedHeading): Rule =>
  defineRule({
    meta: { description },
    create: (context) => ({
      document: (): void => {
        const found = pipe(
          subHeadingsOf(context),
          Arr.filter(({ text }) => Option.isSome(Str.search(pattern)(text))),
        );
        for (const heading of found) {
          context.report({ node: heading.node, message: `${heading.text}: ${message}` });
        }
      },
    }),
  });

/** @hime5 y8-rules.rule-builders.max-lines */
interface MaxLines {
  readonly fallback: number;
  readonly description: string;
}

export const maxLines = ({ fallback, description }: MaxLines): Rule => {
  const MaxSchema = Schema.Finite.pipe(Schema.withDecodingDefaultKey(Effect.succeed(fallback)));
  return defineRule({
    meta: { description },
    options: Schema.Struct({ max: MaxSchema }),
    create: (context) => ({
      document: (): void => {
        const { max } = context.options;
        const count = pipe(context.lines, Arr.reverse, Arr.dropWhile(Str.isEmpty)).length;
        if (count > max) {
          context.report({
            line: Num.increment(max),
            message: `${String(count)} lines; keep it within ${String(max)}`,
          });
        }
      },
    }),
  });
};

/** @hime5 y8-rules.rule-builders.no-shouting */
const NO_SHOUTING: Rule = defineRule({
  meta: { description: "No MUST, CRITICAL, MANDATORY or IMPORTANT in capitals as emphasis" },
  create: (context) => ({
    document: (): void => {
      const found = pipe(
        proseNodes(context),
        Arr.filter((node) => SHOUTING.test(context.textOf(node))),
      );
      for (const node of found) {
        context.report({
          node,
          message: "Write the instruction plainly without capitals for emphasis",
        });
      }
    },
  }),
});

export const noShouting = (): Rule => NO_SHOUTING;

/** @hime5 y8-rules.rule-builders.no-time-sensitive */
const NO_TIME_SENSITIVE: Rule = defineRule({
  meta: { description: "No wording that expires, such as dates or as of" },
  create: (context) => ({
    document: (): void => {
      const found = pipe(
        proseNodes(context),
        Arr.filter((node) => EXPIRING.test(context.textOf(node))),
      );
      for (const node of found) {
        context.report({ node, message: "This wording expires; state what holds without a date" });
      }
    },
  }),
});

export const noTimeSensitive = (): Rule => NO_TIME_SENSITIVE;

/** @hime5 y8-rules.rule-builders.title-rule */
interface TitleRule {
  readonly description: string;
  readonly expected: (context: RuleContext) => Option.Option<string>;
  readonly readsOtherFiles?: boolean;
}

export const titleRule = ({ description, expected, readsOtherFiles = false }: TitleRule): Rule =>
  defineRule({
    meta: { description, readsOtherFiles },
    create: (context) => ({
      document: (): void => {
        const title = titleOf(context);
        if (Option.isNone(title)) {
          context.report({ line: FIRST_LINE, message: "Start with a level 1 title" });
          return;
        }
        for (const name of Option.toArray(expected(context))) {
          if (title.value.text !== name) {
            context.report({
              node: title.value.node,
              message: `The title ${title.value.text} is not ${name}`,
            });
          }
        }
      },
    }),
  });
