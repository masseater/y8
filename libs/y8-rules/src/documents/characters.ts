import { Array as Arr, String as Str, pipe } from "effect";

export const isAsciiLetter = (character: string): boolean =>
  (character >= "a" && character <= "z") || (character >= "A" && character <= "Z");

export const isAsciiAlphanumeric = (character: string): boolean =>
  isAsciiLetter(character) || (character >= "0" && character <= "9");

export const leadingRun =
  (keep: (character: string) => boolean) =>
  (text: string): string =>
    pipe(Str.split(text, ""), Arr.takeWhile(keep), Arr.join(""));
