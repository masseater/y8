import { includesAny } from "@r_masseater/quinvaro";
import { defineRule, proseNodes } from "@r_masseater/y8";
import { Array as Arr, String as Str, pipe } from "effect";

import type { Rule } from "#/y8-types.ts";

/** @hime5 y8-rules.no-placeholder.placeholder-words */
const PLACEHOLDER_WORDS: ReadonlySet<string> = new Set(["TODO", "FIXME", "TBD", "WIP"]);

/** @hime5 y8-rules.no-placeholder.placeholder-phrase */
const PLACEHOLDER_PHRASE: readonly string[] = ["coming", "soon"];

/** @hime5 y8-rules.no-placeholder.word-segmenter */
const WORD_SEGMENTER = new Intl.Segmenter("en", { granularity: "word" });

const wordsOf = (text: string): readonly string[] =>
  pipe(
    Arr.fromIterable(WORD_SEGMENTER.segment(text)),
    Arr.filter(({ isWordLike }) => isWordLike === true),
    Arr.map(({ segment }) => segment),
  );

const mayHoldWord = includesAny([...PLACEHOLDER_WORDS]);

const mayHoldPhrase = includesAny(PLACEHOLDER_PHRASE);

const isPhrase = (words: readonly string[]): boolean =>
  Arr.join(words, " ") === Arr.join(PLACEHOLDER_PHRASE, " ");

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
    pipe(words, Arr.map(Str.toLowerCase), Arr.window(PLACEHOLDER_PHRASE.length), Arr.some(isPhrase))
  );
};

/** @hime5 y8-rules.no-placeholder.rule */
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
