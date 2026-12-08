import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { Rule, RuleContext } from "#/config/index.ts";
import { defineRule } from "#/rule/index.ts";

import { proseNodes, subHeadingsOf, titleOf } from "./markdown.ts";
import { numberOption } from "./options.ts";

/**
 * Offset from a line limit to the first line past it, and the line a missing title is reported on.
 * @hime5 y8.shapes.next-line
 */
const NEXT_LINE = 1;

/**
 * Capitalized emphasis words that read as shouting in agent instructions.
 * @hime5 y8.shapes.shouting
 */
const SHOUTING = /\b(?:MUST|CRITICAL|MANDATORY|IMPORTANT)\b/u;

/**
 * Wording that goes stale over time, such as dates, months with years and as of, in English and
 * Japanese.
 * @hime5 y8.shapes.expiring
 */
const EXPIRING =
  /\b(?:as of|currently|until (?:january|february|march|april|may|june|july|august|september|october|november|december|\d{4}))\b|\b(?:january|february|march|april|may|june|july|august|september|october|november|december) \d{4}\b|\b\d{4}-\d{2}-\d{2}\b|\d{4}年\d{1,2}月|現時点|現在のところ/iu;

/** Settings for a rule that forbids section headings matching a pattern. */
export interface BannedHeading {
  readonly pattern: RegExp;
  readonly description: string;
  readonly message: string;
}

/** Builds a rule that reports every section heading matching a forbidden pattern. */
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

/** Settings for a length rule: a default limit and the rule's description. */
export interface MaxLines {
  readonly fallback: number;
  readonly description: string;
}

/**
 * Builds a rule that reports a document longer than its configured limit, ignoring trailing blank
 * lines.
 */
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

/**
 * Rule that reports prose using capitalized emphasis words instead of plain instructions.
 * @hime5 y8.shapes.no-shouting
 */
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

/**
 * Rule that reports prose whose wording expires, so documents state what holds without dates.
 * @hime5 y8.shapes.no-time-sensitive
 */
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

/** Settings for a title rule: its description and how to compute the title a file should have. */
export interface TitleRule {
  readonly description: string;
  readonly expected: (context: RuleContext) => Option.Option<string>;
}

/** Builds a rule requiring a level 1 title and, when one is expected, that the title matches it. */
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
