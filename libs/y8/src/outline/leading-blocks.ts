import { Array as Arr, Predicate, String as Str, pipe } from "effect";
import { parseFragment } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";

import { TAG } from "#/native/index.ts";
import type { MarkdownNode } from "#/native/index.ts";
import type { RuleContext } from "#/run-rules/index.ts";

/** @hime5 y8.leading-blocks.word */
const WORD = /[\p{Letter}\p{Number}]/u;

const htmlChildren = (
  node: DefaultTreeAdapterTypes.Node,
): readonly DefaultTreeAdapterTypes.Node[] => {
  if ("childNodes" in node) {
    return node.childNodes;
  }
  return [];
};

const holdsHtmlImage = (node: DefaultTreeAdapterTypes.Node): boolean =>
  node.nodeName === "img" || pipe(htmlChildren(node), Arr.some(holdsHtmlImage));

const holdsHtmlWord = (node: DefaultTreeAdapterTypes.Node): boolean =>
  ("value" in node && WORD.test(node.value)) || pipe(htmlChildren(node), Arr.some(holdsHtmlWord));

const holdsImage =
  (context: RuleContext) =>
  (node: MarkdownNode): boolean =>
    node.type === TAG.image ||
    ((node.type === TAG.inlineHtml || node.type === TAG.htmlBlock) &&
      holdsHtmlImage(parseFragment(context.textOf(node)))) ||
    pipe(node.children, Arr.some(holdsImage(context)));

const holdsWord =
  (context: RuleContext) =>
  (node: MarkdownNode): boolean => {
    if (node.type === TAG.htmlBlock) {
      return holdsHtmlWord(parseFragment(context.textOf(node)));
    }
    if (node.type === TAG.text || node.type === TAG.code) {
      return WORD.test(node.data.text);
    }
    return (
      node.type === TAG.math ||
      (node.type !== TAG.image && pipe(node.children, Arr.some(holdsWord(context))))
    );
  };

export const isImageBlock =
  (context: RuleContext) =>
  (node: MarkdownNode): boolean =>
    (node.type === TAG.paragraph || node.type === TAG.htmlBlock) &&
    holdsImage(context)(node) &&
    !holdsWord(context)(node);

const isHtmlComment =
  (context: RuleContext) =>
  (node: MarkdownNode): boolean => {
    if (node.type !== TAG.htmlBlock) {
      return false;
    }
    const written = pipe(
      parseFragment(context.textOf(node)).childNodes,
      Arr.filter((child) => !("value" in child) || Str.isNonEmpty(Str.trim(child.value))),
    );
    return (
      Arr.isArrayNonEmpty(written) &&
      pipe(
        written,
        Arr.every(({ nodeName }) => nodeName === "#comment"),
      )
    );
  };

export const leadingBlocks = (context: RuleContext): readonly MarkdownNode[] => {
  const isShown = Predicate.not(isHtmlComment(context));
  return pipe(context.root.children, Arr.filter(isShown), Arr.dropWhile(isImageBlock(context)));
};
