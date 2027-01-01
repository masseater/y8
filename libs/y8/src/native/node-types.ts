import { Struct } from "effect";

/** @hime5 y8.node-types.tag */
export const TAG = {
  document: "document",
  paragraph: "paragraph",
  heading: "heading",
  blockQuote: "blockQuote",
  codeBlock: "codeBlock",
  htmlBlock: "htmlBlock",
  list: "list",
  listItem: "listItem",
  footnoteDefinition: "footnoteDefinition",
  table: "table",
  tableHead: "tableHead",
  tableRow: "tableRow",
  tableCell: "tableCell",
  emphasis: "emphasis",
  strong: "strong",
  strikethrough: "strikethrough",
  link: "link",
  image: "image",
  text: "text",
  code: "code",
  html: "html",
  inlineHtml: "inlineHtml",
  softBreak: "softBreak",
  hardBreak: "hardBreak",
  thematicBreak: "thematicBreak",
  math: "math",
  mathBlock: "mathBlock",
  footnoteReference: "footnoteReference",
  taskListMarker: "taskListMarker",
  other: "other",
} as const;

export const tag = (): typeof TAG => TAG;

export const TAGS = Struct.keys(TAG);

/** @hime5 y8.node-types.link-kinds */
export const LINK_KINDS = [
  "inline",
  "reference",
  "collapsed",
  "shortcut",
  "autolink",
  "email",
] as const;

type LinkKind = (typeof LINK_KINDS)[number];

export type NodeType = keyof typeof TAG;

/** @hime5 y8.node-types.position */
export interface Position {
  readonly line: number;
  readonly column: number;
}

/** @hime5 y8.node-types.no-data */
type NoData = Readonly<Record<string, never>>;

/** @hime5 y8.node-types.text-data */
interface TextData {
  readonly text: string;
}

/** @hime5 y8.node-types.label-data */
interface LabelData {
  readonly label: string;
}

/** @hime5 y8.node-types.link-data */
export interface LinkData extends LabelData {
  readonly link: LinkKind;
  readonly destination: string;
  readonly title: string;
}

/** @hime5 y8.node-types.own-data */
interface OwnData {
  readonly heading: { readonly level: number; readonly setext: boolean };
  readonly codeBlock: { readonly fenced: boolean; readonly info: string };
  readonly list: { readonly ordered: boolean; readonly start?: number };
  readonly link: LinkData;
  readonly image: LinkData;
  readonly text: TextData;
  readonly code: TextData;
  readonly footnoteDefinition: LabelData;
  readonly footnoteReference: LabelData;
  readonly math: { readonly display: boolean };
  readonly taskListMarker: { readonly checked: boolean };
}

/** @hime5 y8.node-types.node-data */
export type NodeData = OwnData & Readonly<Record<Exclude<NodeType, keyof OwnData>, NoData>>;

interface NodeAs<Type extends NodeType> {
  readonly type: Type;
  readonly id: number;
  readonly start: number;
  readonly end: number;
  readonly parent: MarkdownNode | undefined;
  readonly children: readonly MarkdownNode[];
  readonly data: NodeData[Type];
}

export type NodeOf<Type extends NodeType> = { readonly [Each in Type]: NodeAs<Each> }[Type];

/** @hime5 y8.node-types.markdown-node */
export type MarkdownNode = NodeOf<NodeType>;
