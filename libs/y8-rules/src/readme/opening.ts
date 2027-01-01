import { withoutSuffix } from "@r_masseater/quinvaro";
import {
  defineRule,
  descendants,
  externalDestinationOf,
  isImageBlock,
  leadingBlocks,
  plainText,
  sentenceCount,
  tag,
  titleOf,
} from "@r_masseater/y8";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { FIRST_LINE } from "#/first-line.ts";
import { titleRule } from "#/rule-builders/index.ts";
import type { MarkdownNode, Rule, RuleContext } from "#/y8-types.ts";

import { nameOf, publishedManifest } from "./published-manifest.ts";

/** @hime5 y8-rules.readme.summary-sentences */
const SUMMARY_SENTENCES = 2;

/** @hime5 y8-rules.readme.docs-words */
const DOCS_WORDS: ReadonlySet<string> = new Set(["guide", "documentation"]);

/** @hime5 y8-rules.readme.docs-word-ending */
const DOCS_WORD_ENDING = "doc";

/** @hime5 y8-rules.readme.plural-ending */
const PLURAL_ENDING = "s";

/** @hime5 y8-rules.readme.japanese-docs-word */
const JAPANESE_DOCS_WORD = "ドキュメント";

/** @hime5 y8-rules.readme.between-words */
const BETWEEN_WORDS = /[^a-z\d]+/u;

const isDocsWord = (word: string): boolean => {
  const singular = withoutSuffix(PLURAL_ENDING)(word);
  return DOCS_WORDS.has(singular) || Str.endsWith(DOCS_WORD_ENDING)(singular);
};

const namesDocs = (text: string): boolean =>
  Str.includes(JAPANESE_DOCS_WORD)(text) ||
  pipe(Str.split(Str.toLowerCase(text), BETWEEN_WORDS), Arr.some(isDocsWord));

/** @hime5 y8-rules.readme.title */
export const readmeTitle: Rule = titleRule({
  description: "A README opens with one title, which is the package name when published",
  readsOtherFiles: true,
  expected: (context) => Option.flatMap(publishedManifest(context), nameOf),
});

/** @hime5 y8-rules.readme.summary */
export const readmeSummary: Rule = defineRule({
  meta: { description: "One or two sentences right after the title say what the package is" },
  create: (context) => ({
    document: (): void => {
      if (Option.isNone(titleOf(context))) {
        return;
      }
      const next = pipe(
        leadingBlocks(context),
        Arr.tail,
        Option.map(
          Arr.dropWhile((node) => node.type === tag().blockQuote || isImageBlock(context)(node)),
        ),
        Option.flatMap(Arr.head),
      );
      const isSummary = pipe(
        next,
        Option.exists(
          (node) =>
            node.type === tag().paragraph &&
            sentenceCount(plainText(context)(node)) <= SUMMARY_SENTENCES,
        ),
      );
      if (!isSummary) {
        context.report({
          line: FIRST_LINE,
          message: `Put a summary of at most ${String(SUMMARY_SENTENCES)} sentences right after the title`,
        });
      }
    },
  }),
});

const isDocsLink =
  (context: RuleContext) =>
  (node: MarkdownNode): boolean =>
    node.type === tag().link &&
    pipe(
      externalDestinationOf(node),
      Option.exists((destination) => namesDocs(destination) || namesDocs(plainText(context)(node))),
    );

/** @hime5 y8-rules.readme.usage */
export const readmeUsage: Rule = defineRule({
  meta: {
    description: "A published README shows how to start: a code block or a link to the docs",
    readsOtherFiles: true,
  },
  create: (context) => ({
    document: (): void => {
      const nodes = descendants(context.root);
      const hasCode = pipe(
        nodes,
        Arr.some((node) => node.type === tag().codeBlock),
      );
      const hasDocs = pipe(nodes, Arr.some(isDocsLink(context)));
      if (Option.isSome(publishedManifest(context)) && !hasCode && !hasDocs) {
        context.report({
          line: FIRST_LINE,
          message: "Add a usage example or a link to the documentation",
        });
      }
    },
  }),
});
