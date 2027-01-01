import { Array as Arr, Match, String as Str, pipe } from "effect";

import { TAG, descendants, nodesOutsideCode } from "#/native/index.ts";
import type { MarkdownNode } from "#/native/index.ts";
import type { RuleContext } from "#/run-rules/index.ts";

/** @hime5 y8.plain-text.break-text */
const BREAK_TEXT = " ";

export const codeTextOf =
  (context: RuleContext) =>
  (node: MarkdownNode): string => {
    if (node.type === TAG.text || node.type === TAG.code) {
      return node.data.text;
    }
    return context.textOf(node);
  };

const plainPartOf =
  (context: RuleContext) =>
  (node: MarkdownNode): string =>
    Match.value(node.type).pipe(
      Match.whenOr(TAG.text, TAG.code, () => codeTextOf(context)(node)),
      Match.whenOr(TAG.softBreak, TAG.hardBreak, () => BREAK_TEXT),
      Match.orElse(() => ""),
    );

export const plainText =
  (context: RuleContext) =>
  (node: MarkdownNode): string =>
    pipe(descendants(node), Arr.map(plainPartOf(context)), Arr.join(""), Str.trim);

export const proseNodes = ({ root }: RuleContext): readonly MarkdownNode[] =>
  pipe(
    nodesOutsideCode(root),
    Arr.filter((node) => node.type === TAG.text),
  );
