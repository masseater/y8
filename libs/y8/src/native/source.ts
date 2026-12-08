import { STRING_WORDS, WORD, aligned, fieldsOf, spanText, wordsOf } from "@r_masseater/lint-host";

/**
 * Word offset where the header starts and the index of the first word of a string span.
 * @hime5 y8.source.empty
 */
const EMPTY = 0;

/**
 * Index of the word that holds a string span's byte length.
 * @hime5 y8.source.byte
 */
const BYTE = 1;

/**
 * Encoding the native addon writes its strings in.
 * @hime5 y8.source.utf8
 */
const UTF8 = "utf8";

/**
 * Number of 32-bit words at the start of the buffer before the node table.
 * @hime5 y8.source.header-words
 */
const HEADER_WORDS = 5;

/**
 * Word positions in the header of the node, string and line counts and the text length.
 * @hime5 y8.source.header
 */
const HEADER = { nodeCount: 0, stringCount: 1, lineCount: 2, textLength: 3 } as const;

/**
 * Number of 32-bit words each Markdown node takes in the node table.
 * @hime5 y8.source.node-words
 */
export const NODE_WORDS = 8;

/**
 * Word positions inside a node record: its tag, span, tree links and two extra slots.
 * @hime5 y8.source.field
 */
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

/**
 * Markdown node kinds in the order of the numeric tags the native parser writes.
 * @hime5 y8.source.tags
 */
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

/**
 * Read access to the buffer the native Markdown parser returns: node table, line starts, text and
 * strings.
 */
export interface SourceView {
  readonly nodeCount: number;
  readonly nodes: Uint32Array;
  readonly lineStarts: Uint32Array;
  readonly text: () => string;
  readonly slice: (start: number, end: number) => string;
  readonly stringAt: (index: number) => string;
}

/**
 * Shared UTF-8 decoder that turns slices of the buffer into text.
 * @hime5 y8.source.decoder
 */
const decoder = new TextDecoder();

/** Rounds a byte length up to whole words, since sections of the buffer are word-aligned. */
const padded = (length: number): number => Math.ceil(length / WORD) * WORD;

/** Turns a byte range of the buffer into text. */
const decode = (from: Uint8Array, start: number, end: number): string =>
  decoder.decode(from.subarray(start, end));

/**
 * Lays out the sections of a parsed buffer so rules can read nodes, lines and strings without
 * copying.
 */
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
