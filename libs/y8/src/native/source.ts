import { once } from "@r_masseater/quinvaro";
import {
  stringWords,
  wordBytes,
  aligned,
  fieldsOf,
  spanText,
  wordsOf,
} from "@r_masseater/vpa-lintframe/addon";
import { String as Str } from "effect";

/** @hime5 y8.source.empty */
const EMPTY = 0;

/** @hime5 y8.source.byte */
const BYTE = 1;

/** @hime5 y8.source.utf8 */
const UTF8 = "utf8";

/** @hime5 y8.source.header-words */
const HEADER_WORDS = 7;

/** @hime5 y8.source.header */
const HEADER = {
  nodeCount: 0,
  stringCount: 1,
  lineCount: 2,
  textLength: 3,
  yamlStart: 5,
  yamlEnd: 6,
} as const;

/** @hime5 y8.source.node-words */
export const NODE_WORDS = 8;

/** @hime5 y8.source.field */
export const FIELD = {
  tag: 0,
  start: 1,
  end: 2,
  parent: 3,
  firstChild: 4,
  nextSibling: 5,
  first: 6,
  second: 7,
} as const;

/** @hime5 y8.source.tag-by-name */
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

export const TAGS = [
  TAG.document,
  TAG.paragraph,
  TAG.heading,
  TAG.blockQuote,
  TAG.codeBlock,
  TAG.htmlBlock,
  TAG.list,
  TAG.listItem,
  TAG.footnoteDefinition,
  TAG.table,
  TAG.tableHead,
  TAG.tableRow,
  TAG.tableCell,
  TAG.emphasis,
  TAG.strong,
  TAG.strikethrough,
  TAG.link,
  TAG.image,
  TAG.text,
  TAG.code,
  TAG.html,
  TAG.inlineHtml,
  TAG.softBreak,
  TAG.hardBreak,
  TAG.thematicBreak,
  TAG.math,
  TAG.mathBlock,
  TAG.footnoteReference,
  TAG.taskListMarker,
  TAG.other,
] as const;

/** @hime5 y8.source.source-view */
export interface SourceView {
  readonly nodeCount: number;
  readonly nodes: Uint32Array;
  readonly lineStarts: Uint32Array;
  readonly text: () => string;
  readonly yaml: () => string;
  readonly slice: (start: number, end: number) => string;
  readonly stringAt: (index: number) => string;
}

/** @hime5 y8.source.decoder */
const decoder = new TextDecoder(UTF8, { ignoreBOM: true });

const padded = (length: number): number => Math.ceil(length / wordBytes()) * wordBytes();

type Written = Pick<SourceView, "text" | "slice">;

const writtenIn = (bytes: Uint8Array): Written => {
  const text = once(() => decoder.decode(bytes));
  return {
    text,
    slice: (start, end): string => {
      if (text().length === bytes.length) {
        return Str.slice(start, end)(text());
      }
      return decoder.decode(bytes.subarray(start, end));
    },
  };
};

export const sourceView = (raw: Uint8Array): SourceView => {
  const buffer = aligned(raw);
  const words = wordsOf(buffer);
  const { nodeCount, stringCount, lineCount, textLength, yamlStart, yamlEnd } = fieldsOf(
    words(EMPTY, HEADER_WORDS),
  )(HEADER);
  const stringsAt = HEADER_WORDS + nodeCount * NODE_WORDS;
  const linesAt = stringsAt + stringCount * stringWords();
  const textAt = (linesAt + lineCount) * wordBytes();
  const written = writtenIn(buffer.subarray(textAt, textAt + textLength));
  const blob = buffer.subarray(textAt + padded(textLength));
  const stringAt = spanText(words(stringsAt, stringCount * stringWords()))(blob, UTF8)(EMPTY, BYTE);
  return {
    nodeCount,
    nodes: words(HEADER_WORDS, nodeCount * NODE_WORDS),
    lineStarts: words(linesAt, lineCount),
    ...written,
    yaml: () => written.slice(yamlStart, yamlEnd),
    stringAt,
  };
};
