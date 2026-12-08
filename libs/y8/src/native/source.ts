import { STRING_WORDS, WORD, aligned, fieldsOf, spanText, wordsOf } from "@r_masseater/lint-host";

/** @hime5 y8.source.empty Word offset where the header starts and the index of the first word of a string span. */
const EMPTY = 0;

/** @hime5 y8.source.byte Index of the word that holds a string span's byte length. */
const BYTE = 1;

/** @hime5 y8.source.utf8 Encoding the native addon writes its strings in. */
const UTF8 = "utf8";

/** @hime5 y8.source.header-words Number of 32-bit words at the start of the buffer before the node table. */
const HEADER_WORDS = 5;

/** @hime5 y8.source.header Word positions in the header of the node, string and line counts and the text length. */
const HEADER = { nodeCount: 0, stringCount: 1, lineCount: 2, textLength: 3 } as const;

/** @hime5 y8.source.node-words Number of 32-bit words each Markdown node takes in the node table. */
export const NODE_WORDS = 8;

/** @hime5 y8.source.field Word positions inside a node record: its tag, span, tree links and two extra slots. */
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

/** @hime5 y8.source.tags Markdown node kinds in the order of the numeric tags the native parser writes. */
export const TAGS = [
  "document",
  "paragraph",
  "heading",
  "blockQuote",
  "codeBlock",
  "htmlBlock",
  "list",
  "listItem",
  "footnoteDefinition",
  "table",
  "tableHead",
  "tableRow",
  "tableCell",
  "emphasis",
  "strong",
  "strikethrough",
  "link",
  "image",
  "text",
  "code",
  "html",
  "inlineHtml",
  "softBreak",
  "hardBreak",
  "thematicBreak",
  "math",
  "mathBlock",
  "footnoteReference",
  "taskListMarker",
  "other",
] as const;

export interface SourceView {
  readonly nodeCount: number;
  readonly nodes: Uint32Array;
  readonly lineStarts: Uint32Array;
  readonly text: () => string;
  readonly slice: (start: number, end: number) => string;
  readonly stringAt: (index: number) => string;
}

/** @hime5 y8.source.decoder Shared UTF-8 decoder that turns slices of the buffer into text. */
const decoder = new TextDecoder();

const padded = (length: number): number => Math.ceil(length / WORD) * WORD;

const decode = (from: Uint8Array, start: number, end: number): string =>
  decoder.decode(from.subarray(start, end));

export const sourceView = (raw: Uint8Array): SourceView => {
  const buffer = aligned(raw);
  const words = wordsOf(buffer);
  const { nodeCount, stringCount, lineCount, textLength } = fieldsOf(words(EMPTY, HEADER_WORDS))(
    HEADER,
  );
  const stringsAt = HEADER_WORDS + nodeCount * NODE_WORDS;
  const linesAt = stringsAt + stringCount * STRING_WORDS;
  const textAt = (linesAt + lineCount) * WORD;
  const bytes = buffer.subarray(textAt, textAt + textLength);
  const blob = buffer.subarray(textAt + padded(textLength));
  const stringAt = spanText(words(stringsAt, stringCount * STRING_WORDS))(blob, UTF8)(EMPTY, BYTE);
  return {
    nodeCount,
    nodes: words(HEADER_WORDS, nodeCount * NODE_WORDS),
    lineStarts: words(linesAt, lineCount),
    text: () => decoder.decode(bytes),
    slice: (start, end) => decode(bytes, start, end),
    stringAt,
  };
};
