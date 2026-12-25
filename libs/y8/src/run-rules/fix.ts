import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { Report } from "#/config/index.ts";

import type { Document } from "./document.ts";

type Edit = NonNullable<Report["fix"]>;

/** @hime5 y8.fix.bom */
const BYTE_ORDER_MARK = "\uFEFF";

/** @hime5 y8.fix.line-break */
const LINE_BREAK = "\n";

/** @hime5 y8.fix.other-line-breaks */
const OTHER_LINE_BREAKS = ["\r\n", "\r"] as const;

/** @hime5 y8.fix.line-breaks */
const LINE_BREAKS = /\r\n|\r|\n/gu;

/** @hime5 y8.fix.text-start */
const TEXT_START = 0;

/** @hime5 y8.fix.first */
const FIRST = 1;

/** @hime5 y8.fix.written-edit */
interface WrittenEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

const withoutMark = (raw: string): string => {
  if (Str.startsWith(BYTE_ORDER_MARK)(raw)) {
    return Str.slice(BYTE_ORDER_MARK.length)(raw);
  }
  return raw;
};

const lineBreakOf = (written: string): string =>
  pipe(
    OTHER_LINE_BREAKS,
    Arr.findFirst((lineBreak) => Str.includes(lineBreak)(written)),
    Option.getOrElse(() => LINE_BREAK),
  );

export const writtenEdit = (
  raw: string,
  positionOf: Document["positionOf"],
): ((edit: Edit) => WrittenEdit) => {
  const written = withoutMark(raw);
  const lineStarts = [
    TEXT_START,
    ...pipe(
      Arr.fromIterable(Str.matchAll(LINE_BREAKS)(written)),
      Arr.map(({ index = TEXT_START, [TEXT_START]: lineBreak }) => index + lineBreak.length),
    ),
  ];
  const offsetOf = (offset: number): number => {
    const { line, column } = positionOf(offset);
    return pipe(
      Arr.get(lineStarts, line - FIRST),
      Option.map((start) => Math.min(start + column - FIRST, written.length)),
      Option.getOrElse(() => written.length),
    );
  };
  const lineBreak = lineBreakOf(written);
  return ({ start, end, text }) => ({
    range: [offsetOf(start), offsetOf(end)],
    text: Str.replaceAll(LINE_BREAK, lineBreak)(text),
  });
};
