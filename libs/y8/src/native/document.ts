import { once } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Record, String as Str, pipe } from "effect";

import { LINK_KINDS, TAG, TAGS } from "./node-types.ts";
import type { LinkData, MarkdownNode, NodeData, NodeOf, NodeType, Position } from "./node-types.ts";
import { FIELD, NODE_WORDS } from "./source.ts";
import type { SourceView } from "./source.ts";

/** @hime5 y8.document.none */
const NONE = 0;

/** @hime5 y8.document.root */
const ROOT = 0;

/** @hime5 y8.document.next */
const NEXT = 1;

/** @hime5 y8.document.set */
const SET = 1;

/** @hime5 y8.document.title */
const TITLE = 1;

/** @hime5 y8.document.label */
const LABEL = 2;

/** @hime5 y8.document.half */
const HALF = 0.5;

/** @hime5 y8.document.line-break */
const LINE_BREAK = "\n";

/** @hime5 y8.document.visit-key */
export type VisitKey = NodeType | `${NodeType}:exit`;

/** @hime5 y8.document.handler */
export type Handler = (node: MarkdownNode) => void;

/** @hime5 y8.document.document */
export interface Document {
  readonly root: MarkdownNode;
  readonly text: string;
  readonly lines: readonly string[];
  readonly yaml: string;
  readonly textOf: (node: Pick<MarkdownNode, "start" | "end">) => string;
  readonly positionOf: (offset: number) => Position;
  readonly walk: (handlersOf: (key: VisitKey) => readonly Handler[]) => void;
}

/** @hime5 y8.document.fields */
interface Fields {
  readonly view: SourceView;
  readonly first: number;
  readonly second: number;
  readonly source: () => string;
}

const nameIn =
  <Name extends string>(names: readonly Name[], kind: string) =>
  (code: number): Name =>
    pipe(
      Arr.get(names, code),
      Option.getOrThrowWith(
        () =>
          new RangeError(`The addon of y8 sent an unknown ${kind} with the code ${String(code)}`),
      ),
    );

const linkKindOf = nameIn(LINK_KINDS, "link kind");

const nodeTypeOf = nameIn(TAGS, "node type");

const linkData = ({ view, first, second }: Fields): LinkData => ({
  link: linkKindOf(first),
  destination: view.stringAt(second),
  title: view.stringAt(second + TITLE),
  label: view.stringAt(second + LABEL),
});

const listData = ({ first, second }: Fields): NodeData["list"] => ({
  ordered: first === SET,
  ...pipe(
    Option.liftPredicate(second, (value) => value !== NONE),
    Option.match({
      onNone: () => ({}),
      onSome: (value) => ({ start: value - NEXT }),
    }),
  ),
});

const textData = ({ view, first, source }: Fields): NodeData["text"] => ({
  text: pipe(
    Option.liftPredicate(first, (place) => place !== NONE),
    Option.match({
      onNone: source,
      onSome: (place) => view.stringAt(place - NEXT),
    }),
  ),
});

const labelData = ({ view, first }: Fields): NodeData["footnoteReference"] => ({
  label: view.stringAt(first),
});

/** @hime5 y8.document.data-of */
const DATA_OF: { readonly [Type in NodeType]: (fields: Fields) => NodeData[Type] } = {
  ...pipe(
    TAG,
    Record.map(() => () => ({})),
  ),
  heading: ({ first, second }) => ({ level: first, setext: second === SET }),
  codeBlock: ({ view, first, second }) => ({ fenced: first === SET, info: view.stringAt(second) }),
  list: listData,
  link: linkData,
  image: linkData,
  text: textData,
  code: textData,
  footnoteDefinition: labelData,
  footnoteReference: labelData,
  math: ({ first }) => ({ display: first === SET }),
  taskListMarker: ({ first }) => ({ checked: first === SET }),
};

/** @hime5 y8.document.tree */
interface Tree {
  readonly at: (id: number) => MarkdownNode;
  readonly typeAt: (id: number) => NodeType;
  readonly field: (id: number, field: number) => number;
}

const childrenOf = (tree: Tree, id: number): readonly MarkdownNode[] => {
  const found: MarkdownNode[] = [];
  for (
    let child = tree.field(id, FIELD.firstChild);
    child !== NONE;
    child = tree.field(child - NEXT, FIELD.nextSibling)
  ) {
    found.push(tree.at(child - NEXT));
  }
  return found;
};

const parentOf = (tree: Tree, id: number): MarkdownNode | undefined =>
  pipe(
    Option.some(tree.field(id, FIELD.parent)),
    Option.filter((parent) => parent !== NONE),
    Option.map((parent) => tree.at(parent - NEXT)),
    Option.getOrUndefined,
  );

/** @hime5 y8.document.place */
interface Place {
  readonly tree: Tree;
  readonly view: SourceView;
  readonly id: number;
}

const nodeOf = <Type extends NodeType>({ tree, view, id }: Place, type: Type): NodeOf<Type> => {
  const children = once(() => childrenOf(tree, id));
  const start = tree.field(id, FIELD.start);
  const end = tree.field(id, FIELD.end);
  const data = once(() =>
    DATA_OF[type]({
      view,
      first: tree.field(id, FIELD.first),
      second: tree.field(id, FIELD.second),
      source: () => view.slice(start, end),
    }),
  );
  return {
    type,
    id,
    start,
    end,
    get parent(): MarkdownNode | undefined {
      return parentOf(tree, id);
    },
    get children(): readonly MarkdownNode[] {
      return children();
    },
    get data(): NodeData[Type] {
      return data();
    },
  };
};

const treeOf = (view: SourceView): Tree => {
  const made = new Map<number, MarkdownNode>();
  const tree: Tree = {
    field: (id, field) => view.nodes[id * NODE_WORDS + field] ?? NONE,
    typeAt: (id) => nodeTypeOf(tree.field(id, FIELD.tag)),
    at: (id) => made.getOrInsertComputed(id, () => nodeOf({ tree, view, id }, tree.typeAt(id))),
  };
  return tree;
};

const callingIn = (
  tree: Tree,
  handlersOf: (type: NodeType) => readonly Handler[],
): ((place: number) => void) => {
  const handlers = new Map(
    pipe(
      TAGS,
      Arr.map((type) => [type, handlersOf(type)]),
    ),
  );
  return (place) => {
    for (const handler of handlers.get(tree.typeAt(place - NEXT)) ?? []) {
      handler(tree.at(place - NEXT));
    }
  };
};

const walkIn =
  (tree: Tree): Document["walk"] =>
  (handlersOf) => {
    const enter = callingIn(tree, handlersOf);
    const leave = callingIn(tree, (type) => handlersOf(`${type}:exit`));
    const pending = [ROOT + NEXT];
    const visit = (place: number): void => {
      if (place > NONE) {
        enter(place);
        pending.push(-place, tree.field(place - NEXT, FIELD.firstChild));
      }
      if (place < NONE) {
        leave(-place);
        pending.push(tree.field(-place - NEXT, FIELD.nextSibling));
      }
    };
    while (Arr.isArrayNonEmpty(pending)) {
      visit(pending.pop() ?? NONE);
    }
  };

const lineOf = (lineStarts: Uint32Array, offset: number): number => {
  let line = NEXT;
  let below = lineStarts.length;
  while (line < below) {
    const middle = Math.floor((line + below) * HALF);
    if ((lineStarts[middle] ?? NONE) <= offset) {
      line = middle + NEXT;
    } else {
      below = middle;
    }
  }
  return line;
};

const positionIn =
  (view: SourceView) =>
  (offset: number): Position => {
    const line = lineOf(view.lineStarts, offset);
    const start = view.lineStarts[line - NEXT] ?? NONE;
    return { line, column: view.slice(start, offset).length + NEXT };
  };

export const documentOf = (view: SourceView): Document => {
  const tree = treeOf(view);
  const lines = once(() => Str.split(view.text(), LINE_BREAK));
  return {
    root: tree.at(ROOT),
    get text(): string {
      return view.text();
    },
    get lines(): readonly string[] {
      return lines();
    },
    get yaml(): string {
      return view.yaml();
    },
    textOf: (node) => view.slice(node.start, node.end),
    positionOf: positionIn(view),
    walk: walkIn(tree),
  };
};
