import { Array as Arr, String as Str, pipe } from "effect";

import { TAG, descendants, nodesOutsideCode } from "#/read-markdown/index.ts";
import type { MarkdownNode } from "#/read-markdown/index.ts";
import type { RuleContext } from "#/run-rules/index.ts";

/** @hime5 y8.plain-text.break-text */
const BREAK_TEXT = " ";

const plainPartOf = (node: MarkdownNode): string => {
  if (node.type === TAG.text || node.type === TAG.code) {
    return node.data.value;
  }
  if (node.type === TAG.softBreak || node.type === TAG.hardBreak) {
    return BREAK_TEXT;
  }
  return "";
};

export const plainText = (node: MarkdownNode): string =>
  pipe(descendants(node), Arr.map(plainPartOf), Arr.join(""), Str.trim);

export const proseNodes = ({ root }: RuleContext): readonly MarkdownNode[] =>
  pipe(
    nodesOutsideCode(root),
    Arr.filter((node) => node.type === TAG.text),
  );
