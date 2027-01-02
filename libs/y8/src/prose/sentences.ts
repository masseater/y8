import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 y8.sentences.sentence-ends */
const SENTENCE_ENDS = ".!?";

/** @hime5 y8.sentences.japanese-sentence-ends */
const JAPANESE_SENTENCE_ENDS = "。！？";

/** @hime5 y8.sentences.sentence-goes-on */
const SENTENCE_GOES_ON = /[\p{Close_Punctuation}。！？]/u;

/** @hime5 y8.sentences.fewest-sentences */
const FEWEST_SENTENCES = 1;

const characterAt = (text: string, at: number): string =>
  pipe(
    text,
    Str.charAt(at),
    Option.getOrElse(() => ""),
  );

const endsSentence = (text: string, at: number): boolean => {
  const character = characterAt(text, at);
  const next = characterAt(text, at + character.length);
  return (
    (Str.includes(character)(SENTENCE_ENDS) && Str.isEmpty(Str.trim(next))) ||
    (Str.includes(character)(JAPANESE_SENTENCE_ENDS) && !SENTENCE_GOES_ON.test(next))
  );
};

export const sentenceCount = (text: string): number =>
  Math.max(
    FEWEST_SENTENCES,
    pipe(
      Arr.makeBy(text.length, (at) => at),
      Arr.filter((at) => endsSentence(text, at)),
    ).length,
  );
