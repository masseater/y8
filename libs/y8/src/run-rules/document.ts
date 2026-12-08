import { Array as Arr, Match, Option, pipe } from "effect";

import type { MarkdownNode, Position } from "#/config/index.ts";
import { FIELD, NODE_WORDS, TAGS } from "#/native/index.ts";
import type { NodeType, SourceView } from "#/native/index.ts";

/** @hime5 y8.document.none Zero value the native tree uses for a missing link, an empty field or no nodes at all. */
const NONE = 0;

/** @hime5 y8.document.root Index of the document's root node and lowest line index. */
const ROOT = 0;

/** @hime5 y8.document.next Shift between the one-based ids the native tree stores and zero-based node indexes or line numbers. */
const NEXT = 1;

/** @hime5 y8.document.set Field value the native tree uses for a true flag, such as ordered, fenced or checked. */
const SET = 1;

/** @hime5 y8.document.title Offset from a link's destination string to its title string in the native string table. */
const TITLE = 1;

/** @hime5 y8.document.label Offset from a link's destination string to its reference label in the native string table. */
const LABEL = 2;

/** @hime5 y8.document.links Link kinds in the order the native parser numbers them. */
const LINKS = [
  "inline",
  "reference",
  "collapsed",
  "shortcut",
  "autolink",
  "email",
  "wiki",
] as const;

export interface Document {
  readonly root: MarkdownNode;
  readonly textOf: (node: MarkdownNode) => string;
  readonly positionOf: (offset: number) => Position;
}

type Data = Readonly<Record<string, unknown>>;

interface Fields {
  readonly view: SourceView;
  readonly type: NodeType;
  readonly first: number;
  readonly second: number;
}

const linkData = ({ view, first, second }: Fields): Data => ({
  link: pipe(
    LINKS,
    Arr.get(first),
    Option.getOrElse(() => LINKS[NONE]),
  ),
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

const dataOf = (fields: Fields): Data =>
  Match.value(fields.type).pipe(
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

export const once = <Value>(make: () => Value): (() => Value) => {
  const made: Value[] = [];
  return () =>
    pipe(
      Arr.head(made),
      Option.getOrElse(() => {
        const value = make();
        made.push(value);
        return value;
      }),
    );
};

interface Tree {
  readonly at: (id: number) => MarkdownNode;
  readonly field: (id: number, field: number) => number;
}

const linked =
  (tree: Tree) =>
  (plusOne: number): Option.Option<MarkdownNode> =>
    pipe(
      Option.some(plusOne),
      Option.filter((value) => value !== NONE),
      Option.map((value) => tree.at(value - NEXT)),
    );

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

const nodeOf = (tree: Tree, view: SourceView, id: number): MarkdownNode => {
  const type = pipe(
    TAGS,
    Arr.get(tree.field(id, FIELD.tag)),
    Option.getOrElse((): NodeType => "other"),
  );
  const children = once(() => childrenOf(tree, id));
  const data = once(() =>
    dataOf({
      view,
      type,
      first: tree.field(id, FIELD.first),
      second: tree.field(id, FIELD.second),
    }),
  );
  return {
    type,
    id,
    start: tree.field(id, FIELD.start),
    end: tree.field(id, FIELD.end),
    get parent(): MarkdownNode | undefined {
      return pipe(linked(tree)(tree.field(id, FIELD.parent)), Option.getOrUndefined);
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
    at: (id) => made.getOrInsertComputed(id, () => nodeOf(tree, view, id)),
  };
  return tree;
};

const positionIn =
  (view: SourceView) =>
  (offset: number): Position => {
    const line = Math.max(
      view.lineStarts.findLastIndex((start) => start <= offset),
      ROOT,
    );
    const start = view.lineStarts[line] ?? NONE;
    return { line: line + NEXT, column: view.slice(start, offset).length + NEXT };
  };

export const documentOf = (view: SourceView): Option.Option<Document> =>
  pipe(
    Option.some(view),
    Option.filter(({ nodeCount }) => nodeCount !== NONE),
    Option.map((source): Document => ({
      root: treeOf(source).at(ROOT),
      textOf: (node) => source.slice(node.start, node.end),
      positionOf: positionIn(source),
    })),
  );
