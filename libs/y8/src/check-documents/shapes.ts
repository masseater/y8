import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { Rule, RuleContext } from "#/config/index.ts";
import { defineRule } from "#/rule/index.ts";

import { proseNodes, subHeadingsOf, titleOf } from "./markdown.ts";
import { numberOption } from "./options.ts";

/** @hime5 y8.shapes.next-line Offset from a line limit to the first line past it, and the line a missing title is reported on. */
const NEXT_LINE = 1;

/** @hime5 y8.shapes.shouting Capitalized emphasis words that read as shouting in agent instructions. */
const SHOUTING = /\b(?:MUST|CRITICAL|MANDATORY|IMPORTANT)\b/u;

/** @hime5 y8.shapes.expiring Wording that goes stale over time, such as dates, months with years and as of, in English and Japanese. */
const EXPIRING =
  /\b(?:as of|currently|until (?:january|february|march|april|may|june|july|august|september|october|november|december|\d{4}))\b|\b(?:january|february|march|april|may|june|july|august|september|october|november|december) \d{4}\b|\b\d{4}-\d{2}-\d{2}\b|\d{4}年\d{1,2}月|現時点|現在のところ/iu;

export interface BannedHeading {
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
          Arr.filter(({ text }) => pattern.test(text)),
        );
        for (const heading of found) {
          context.report({ node: heading.node, message: `${heading.text}: ${message}` });
        }
      },
    }),
  });

export interface MaxLines {
  readonly fallback: number;
  readonly description: string;
}

export const maxLines = ({ fallback, description }: MaxLines): Rule =>
  defineRule({
    meta: { description },
    create: (context) => ({
      document: (): void => {
        const max = numberOption({ key: "max", fallback })(context);
        const count = pipe(context.lines, Arr.reverse, Arr.dropWhile(Str.isEmpty)).length;
        if (count > max) {
          context.report({
            line: max + NEXT_LINE,
            message: `${String(count)} lines; keep it within ${String(max)}`,
          });
        }
      },
    }),
  });

/** @hime5 y8.shapes.no-shouting Rule that reports prose using capitalized emphasis words instead of plain instructions. */
export const noShouting: Rule = defineRule({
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

/** @hime5 y8.shapes.no-time-sensitive Rule that reports prose whose wording expires, so documents state what holds without dates. */
export const noTimeSensitive: Rule = defineRule({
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

export interface TitleRule {
  readonly description: string;
  readonly expected: (context: RuleContext) => Option.Option<string>;
}

export const titleRule = ({ description, expected }: TitleRule): Rule =>
  defineRule({
    meta: { description },
    create: (context) => ({
      document: (): void => {
        const title = titleOf(context);
        if (Option.isNone(title)) {
          context.report({ line: NEXT_LINE, message: "Start with a level 1 title" });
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
