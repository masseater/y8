import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import { parseFragment } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";

import { TAG, descendants } from "#/native/index.ts";
import type { MarkdownNode } from "#/native/index.ts";
import type { RuleContext } from "#/run-rules/index.ts";

const isImage = (node: MarkdownNode): boolean => node.type === TAG.image;

const isInBadge = (node: MarkdownNode): boolean => {
  if (node.type === TAG.text) {
    return (
      Str.isEmpty(Str.trim(node.data.text)) ||
      Option.exists(Option.fromNullishOr(node.parent), isImage)
    );
  }
  return isImage(node) || node.type === TAG.link || node.type === TAG.softBreak;
};

const isBadge = (node: MarkdownNode): boolean => {
  const inside = descendants(node);
  return (
    node.type === TAG.paragraph &&
    pipe(inside, Arr.some(isImage)) &&
    pipe(inside, Arr.every(isInBadge))
  );
};

const isBlankText = (node: DefaultTreeAdapterTypes.ChildNode): boolean =>
  node.nodeName === "#text" && "value" in node && Str.isEmpty(Str.trim(node.value));

const holdsOnly =
  (name: string) =>
  (html: string): boolean => {
    const written = pipe(parseFragment(html).childNodes, Arr.filter(Predicate.not(isBlankText)));
    return (
      Arr.isArrayNonEmpty(written) &&
      pipe(
        written,
        Arr.every(({ nodeName }) => nodeName === name),
      )
    );
  };

const isHtmlOf = (name: string): ((context: RuleContext) => (node: MarkdownNode) => boolean) => {
  const isOnly = holdsOnly(name);
  return (context) => (node) => node.type === TAG.htmlBlock && isOnly(context.textOf(node));
};

const isHtmlImages = isHtmlOf("img");

const isHtmlComments = isHtmlOf("#comment");

export const isImageBlock =
  (context: RuleContext) =>
  (node: MarkdownNode): boolean =>
    isBadge(node) || isHtmlImages(context)(node);

export const leadingBlocks = (context: RuleContext): readonly MarkdownNode[] => {
  const isShown = Predicate.not(isHtmlComments(context));
  return pipe(context.root.children, Arr.filter(isShown), Arr.dropWhile(isImageBlock(context)));
};
