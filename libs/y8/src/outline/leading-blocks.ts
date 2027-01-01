import { Array as Arr, Predicate, String as Str, pipe } from "effect";
import { parseFragment } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";

import { TAG, descendants } from "#/native/index.ts";
import type { MarkdownNode } from "#/native/index.ts";
import type { RuleContext } from "#/run-rules/index.ts";

const isBadge = (node: MarkdownNode): boolean =>
  node.type === TAG.paragraph &&
  pipe(
    descendants(node),
    Arr.some((child) => child.type === TAG.image),
  ) &&
  pipe(
    descendants(node),
    Arr.every((child) =>
      pipe(
        [TAG.image, TAG.link, TAG.text, TAG.softBreak],
        Arr.some((type) => type === child.type),
      ),
    ),
  );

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
  return pipe(context.root.children, Arr.filter(isShown), Arr.dropWhile(isBadge));
};
