import { once } from "@r_masseater/quinvaro";
import { Array as Arr, Match, Option, pipe } from "effect";

import type { MarkdownNode, Position, Visitors } from "#/config/index.ts";
import { FIELD, NODE_WORDS, TAGS } from "#/native/index.ts";
import type { NodeType, SourceView } from "#/native/index.ts";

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

/** @hime5 y8.document.links */
const LINKS = ["inline", "reference", "collapsed", "shortcut", "autolink", "email"] as const;

type Handler = NonNullable<Visitors[NodeType]>;

/** @hime5 y8.document.document */
export interface Document {
  readonly root: MarkdownNode;
  readonly textOf: (node: MarkdownNode) => string;
  readonly positionOf: (offset: number) => Position;
  readonly walk: (handlersOf: (key: keyof Visitors) => readonly Handler[]) => void;
}

/** @hime5 y8.document.data */
type Data = Readonly<Record<string, unknown>>;

/** @hime5 y8.document.fields */
interface Fields {
  readonly view: SourceView;
  readonly type: NodeType;
  readonly first: number;
  readonly second: number;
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

const linkKindOf = nameIn(LINKS, "link kind");

const nodeTypeOf = nameIn(TAGS, "node type");

const linkData = ({ view, first, second }: Fields): Data => ({
  link: linkKindOf(first),
  destination: view.stringAt(second),
  title: view.stringAt(second + TITLE),
  label: view.stringAt(second + LABEL),
});

const listData = ({ first, second }: Fields): Data => ({
  ordered: first === SET,
  ...pipe(
    Option.some(second),
    Option.filter((value) => value !== NONE),
    Option.match({
      onNone: (): Data => ({}),
      onSome: (value): Data => ({ start: value - NEXT }),
    }),
  ),
});

const textIn = ({ view, first }: Fields, source: () => string): string =>
  pipe(
    Option.liftPredicate(first, (place) => place !== NONE),
    Option.match({
      onNone: source,
      onSome: (place) => view.stringAt(place - NEXT),
    }),
  );

const dataOf = (fields: Fields, source: () => string): Data =>
  Match.value(fields.type).pipe(
    Match.whenOr("text", "code", (): Data => ({ text: textIn(fields, source) })),
    Match.when("heading", (): Data => ({ level: fields.first, setext: fields.second === SET })),
    Match.when("codeBlock", (): Data => ({
      fenced: fields.first === SET,
      info: fields.view.stringAt(fields.second),
    })),
    Match.when("list", () => listData(fields)),
    Match.whenOr("footnoteDefinition", "footnoteReference", (): Data => ({
      label: fields.view.stringAt(fields.first),
    })),
    Match.whenOr("link", "image", () => linkData(fields)),
    Match.when("math", (): Data => ({ display: fields.first === SET })),
    Match.when("taskListMarker", (): Data => ({ checked: fields.first === SET })),
    Match.orElse((): Data => ({})),
  );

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

const nodeOf = (tree: Tree, view: SourceView, id: number): MarkdownNode => {
  const type = tree.typeAt(id);
  const children = once(() => childrenOf(tree, id));
  const start = tree.field(id, FIELD.start);
  const end = tree.field(id, FIELD.end);
  const data = once(() =>
    dataOf(
      { view, type, first: tree.field(id, FIELD.first), second: tree.field(id, FIELD.second) },
      () => view.slice(start, end),
    ),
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
    get data(): Data {
      return data();
    },
  };
};

const treeOf = (view: SourceView): Tree => {
  const made = new Map<number, MarkdownNode>();
  const tree: Tree = {
    field: (id, field) => view.nodes[id * NODE_WORDS + field] ?? NONE,
    typeAt: (id) => nodeTypeOf(tree.field(id, FIELD.tag)),
    at: (id) => made.getOrInsertComputed(id, () => nodeOf(tree, view, id)),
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

const documentIn = (view: SourceView): Document => {
  const tree = treeOf(view);
  return {
    root: tree.at(ROOT),
    textOf: (node) => view.slice(node.start, node.end),
    positionOf: positionIn(view),
    walk: walkIn(tree),
  };
};

export const documentOf = (view: SourceView): Option.Option<Document> =>
  pipe(
    Option.some(view),
    Option.filter(({ nodeCount }) => nodeCount !== NONE),
    Option.map(documentIn),
  );
