import type { NodeType } from "./language.ts";

/** @hime5 y8.tag.tag */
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
} as const satisfies { readonly [Type in NodeType]: Type };

export const tag = (): typeof TAG => TAG;
