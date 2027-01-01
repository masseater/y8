import { Array as Arr, pipe } from "effect";

import { TAG } from "./node-types.ts";
import type { MarkdownNode } from "./node-types.ts";

const nodesBelow =
  (opens: (node: MarkdownNode) => boolean) =>
  (top: MarkdownNode): readonly MarkdownNode[] => {
    const found: MarkdownNode[] = [];
    const pending: MarkdownNode[] = Arr.reverse(top.children);
    while (Arr.isArrayNonEmpty(pending)) {
      const next = pending.pop() ?? top;
      found.push(next);
      const below = pipe(
        next.children,
        Arr.filter(() => opens(next)),
      );
      for (const child of Arr.reverse(below)) {
        pending.push(child);
      }
    }
    return found;
  };

const rememberedBy = <Value>(
  read: (node: MarkdownNode) => Value,
): ((node: MarkdownNode) => Value) => {
  const known = new WeakMap<MarkdownNode, Value>();
  return (node) => known.getOrInsertComputed(node, () => read(node));
};

export const descendants: (node: MarkdownNode) => readonly MarkdownNode[] = rememberedBy(
  nodesBelow(() => true),
);

export const nodesOutsideCode: (node: MarkdownNode) => readonly MarkdownNode[] = rememberedBy(
  nodesBelow((node) => node.type !== TAG.codeBlock),
);
