import { groupedUnder } from "@r_masseater/lint-host/collections";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";

import type { MarkdownNode, RuleContext } from "#/config/index.ts";

/**
 * Path separator used when joining and splitting repository paths.
 * @hime5 y8.markdown.separator
 */
const SEPARATOR = "/";

/**
 * Path segment that steps up one directory.
 * @hime5 y8.markdown.parent
 */
const PARENT = "..";

/**
 * Path segment that refers to the same directory.
 * @hime5 y8.markdown.current
 */
const CURRENT = ".";

/**
 * URL scheme prefix that marks a link as external.
 * @hime5 y8.markdown.scheme
 */
const SCHEME = /^[a-z][a-z\d+.-]*:/iu;

/**
 * Prefix of a protocol-relative URL, which also points outside the repository.
 * @hime5 y8.markdown.protocol-relative
 */
const PROTOCOL_RELATIVE = "//";

/**
 * Fragment or query at the end of a link, stripped before resolving a local file.
 * @hime5 y8.markdown.suffix
 */
const SUFFIX = /[#?].*$/u;

/**
 * Backticks around inline code, stripped so headings compare by their plain words.
 * @hime5 y8.markdown.backticks
 */
const BACKTICKS = /^`+|`+$/gu;

/**
 * Sentence-ending punctuation in English and Japanese, used to count sentences.
 * @hime5 y8.markdown.sentence-end
 */
const SENTENCE_END = /[.!?。！？](?=\s|$)/gu;

/**
 * Heading depth of a document title, also assumed when a heading's depth is unknown.
 * @hime5 y8.markdown.title-level
 */
const TITLE_LEVEL = 1;

/**
 * Heading depth of top-level sections below the title.
 * @hime5 y8.markdown.section-level
 */
const SECTION_LEVEL = 2;

/**
 * Count of one, used for the block after the title, dropping a path's last part and the minimum
 * sentence count.
 * @hime5 y8.markdown.one
 */
const ONE = 1;

/** Heading in a document with its node, depth and plain text. */
export interface Heading {
  readonly node: MarkdownNode;
  readonly level: number;
  readonly text: string;
}

/**
 * Heading together with the blocks that follow it until the next heading at the same or higher
 * level.
 */
export interface Section {
  readonly heading: Heading;
  readonly blocks: readonly MarkdownNode[];
}

/** Lists every node under a node in document order. */
export const descendants = (node: MarkdownNode): readonly MarkdownNode[] => {
  const found: MarkdownNode[] = [];
  const pending: MarkdownNode[] = Arr.reverse(node.children);
  while (Arr.isArrayNonEmpty(pending)) {
    const next = pending.pop() ?? node;
    found.push(next);
    pending.push(...Arr.reverse(next.children));
  }
  return found;
};

/** Tells whether a node carries visible text, either plain text or inline code. */
const isTextual = (node: MarkdownNode): boolean => node.type === "text" || node.type === "code";

/** Joins the visible text under a node without code backticks, giving what a reader sees. */
export const plainText =
  (context: RuleContext) =>
  (node: MarkdownNode): string =>
    pipe(
      descendants(node),
      Arr.filter(isTextual),
      Arr.map((part) => Str.replaceAll(BACKTICKS, "")(context.textOf(part))),
      Arr.join(""),
      Str.trim,
    );

/** Reads a heading's depth, falling back to the title depth. */
const levelOf = (node: MarkdownNode): number =>
  pipe(
    Option.fromNullishOr(node.data["level"]),
    Option.filter(Predicate.isNumber),
    Option.getOrElse(() => TITLE_LEVEL),
  );

/** Reads a heading node into its depth and plain text. */
export const headingOf =
  (context: RuleContext) =>
  (node: MarkdownNode): Heading => ({
    node,
    level: levelOf(node),
    text: plainText(context)(node),
  });

/** Lists every heading in a document. */
export const headingsOf = (context: RuleContext): readonly Heading[] =>
  pipe(
    descendants(context.root),
    Arr.filter((node) => node.type === "heading"),
    Arr.map(headingOf(context)),
  );

/** Lists the headings below the title level. */
export const subHeadingsOf = (context: RuleContext): readonly Heading[] =>
  pipe(
    headingsOf(context),
    Arr.filter(({ level }) => level >= SECTION_LEVEL),
  );

/**
 * Exported heading depth of top-level sections for rules that look for sections.
 * @hime5 y8.markdown.exported-section-level
 */
export const sectionLevel = SECTION_LEVEL;

/** Tells whether a node is a heading no deeper than a level, which ends a section of that level. */
const isHeadingAtMost =
  (level: number) =>
  (node: MarkdownNode): boolean =>
    node.type === "heading" && levelOf(node) <= level;

/** Picks out a block that starts a section. */
const asHeadingNode = (node: MarkdownNode): Option.Option<MarkdownNode> =>
  Option.liftPredicate(node, (block) => block.type === "heading");

/** Groups top-level blocks under the heading that starts each section. */
const sectionsUnder = groupedUnder(asHeadingNode)((block: MarkdownNode, next: MarkdownNode) =>
  isHeadingAtMost(levelOf(block))(next),
);

/** Splits a document into sections, each a heading and its blocks. */
export const sectionsOf = (context: RuleContext): readonly Section[] =>
  pipe(
    sectionsUnder(context.root.children),
    Arr.map(({ head, items }) => ({ heading: headingOf(context)(head), blocks: items })),
  );

/** Tells whether text equals one of the names, ignoring case. */
export const matchesAny =
  (names: readonly string[]) =>
  (text: string): boolean =>
    pipe(
      names,
      Arr.some((name) => Str.toLowerCase(name) === Str.toLowerCase(text)),
    );

/**
 * Tells whether a paragraph holds only images and links, as a badge row at the top of a README
 * does.
 */
const isBadge = (node: MarkdownNode): boolean =>
  node.type === "paragraph" &&
  pipe(
    descendants(node),
    Arr.some((child) => child.type === "image"),
  ) &&
  pipe(
    descendants(node),
    Arr.every((child) =>
      pipe(
        ["image", "link", "text", "softBreak"],
        Arr.some((type) => type === child.type),
      ),
    ),
  );

/**
 * HTML block made only of img tags, treated as an image block like a badge row.
 * @hime5 y8.markdown.html-images
 */
const HTML_IMAGES = /^(?:\s*<img\b[^>]*>)+\s*$/iu;

/** Tells whether a block shows only images, either as Markdown badges or HTML img tags. */
export const isImageBlock =
  (context: RuleContext) =>
  (node: MarkdownNode): boolean =>
    isBadge(node) || (node.type === "htmlBlock" && HTML_IMAGES.test(context.textOf(node)));

/** Top-level blocks of a document after any badge rows, where the title and opening should be. */
export const leadingBlocks = (context: RuleContext): readonly MarkdownNode[] =>
  pipe(context.root.children, Arr.dropWhile(isBadge));

/** Finds the level 1 heading that opens a document, if there is one. */
export const titleOf = (context: RuleContext): Option.Option<Heading> =>
  pipe(
    Arr.head(leadingBlocks(context)),
    Option.filter((node) => node.type === "heading" && levelOf(node) === TITLE_LEVEL),
    Option.map((node) => headingOf(context)(node)),
  );

/** Block that follows the title, where the opening paragraph belongs. */
export const afterTitle = (context: RuleContext): Option.Option<MarkdownNode> =>
  Arr.get(leadingBlocks(context), ONE);

/** Counts sentences in text by their ending punctuation, counting at least one. */
export const sentenceCount = (text: string): number =>
  Math.max(ONE, Arr.fromIterable(Str.matchAll(SENTENCE_END)(text)).length);

/** Directory part of a repository path. */
export const directoryOf = (file: string): string =>
  pipe(Str.split(file, SEPARATOR), Arr.dropRight(ONE), Arr.join(SEPARATOR));

/** Joins path parts with slashes, skipping empty ones. */
export const joinPath = (...parts: readonly string[]): string =>
  pipe(parts, Arr.filter(Str.isNonEmpty), Arr.join(SEPARATOR));

/** Resolves dot segments in a path, or gives nothing when it climbs above the repository root. */
export const normalized = (path: string): Option.Option<string> => {
  const kept: string[] = [];
  for (const part of Str.split(path, SEPARATOR)) {
    if (part === PARENT) {
      if (Arr.isArrayEmpty(kept)) {
        return Option.none();
      }
      kept.pop();
    } else if (Str.isNonEmpty(part) && part !== CURRENT) {
      kept.push(part);
    }
  }
  return Option.some(Arr.join(kept, SEPARATOR));
};

/** Percent-decodes a link path, keeping it as written when it cannot be decoded. */
const decoded = (path: string): string =>
  pipe(
    Option.liftThrowable(decodeURI)(path),
    Option.getOrElse(() => path),
  );

/** Tells whether a link points outside the repository, by scheme or protocol-relative form. */
const isExternal = (destination: string): boolean =>
  SCHEME.test(destination) || Str.startsWith(PROTOCOL_RELATIVE)(destination);

/** Reads the URL a link or image node points to. */
export const destinationOf = (node: MarkdownNode): Option.Option<string> =>
  pipe(Option.fromNullishOr(node.data["destination"]), Option.filter(Predicate.isString));

/** Reads a link's target only when it points outside the repository. */
export const externalDestinationOf = (node: MarkdownNode): Option.Option<string> =>
  pipe(destinationOf(node), Option.filter(isExternal));

/** Reads a link's target only when it points inside the repository. */
export const internalDestinationOf = (node: MarkdownNode): Option.Option<string> =>
  pipe(
    destinationOf(node),
    Option.filter((destination) => !isExternal(destination)),
  );

/** Builds a finder for every node in a document that passes a test. */
const nodesWhere =
  (accepts: (node: MarkdownNode) => boolean) =>
  (context: RuleContext): readonly MarkdownNode[] =>
    pipe(descendants(context.root), Arr.filter(accepts));

/** Finds every link and image in a document. */
export const linksOf = nodesWhere((node) => node.type === "link" || node.type === "image");

/**
 * Resolves a relative link to a repository path from the linking file's directory, without its
 * fragment or query.
 */
export const localTargetOf =
  (context: RuleContext) =>
  (node: MarkdownNode): Option.Option<string> =>
    pipe(
      internalDestinationOf(node),
      Option.filter((destination) => !Str.startsWith(SEPARATOR)(destination)),
      Option.map((destination) => decoded(Str.replace(SUFFIX, "")(destination))),
      Option.filter(Str.isNonEmpty),
      Option.flatMap((target) => normalized(joinPath(directoryOf(context.filename), target))),
    );

/** Tells whether a node sits inside a fenced or indented code block. */
const isInCode = (node: MarkdownNode): boolean =>
  pipe(
    Option.fromNullishOr(node.parent),
    Option.match({
      onNone: () => false,
      onSome: (parent) => parent.type === "codeBlock" || isInCode(parent),
    }),
  );

/** Finds text nodes outside code blocks, the prose that wording rules check. */
export const proseNodes = nodesWhere((node) => node.type === "text" && !isInCode(node));

/**
 * Path of a skill's entry file, capturing the skill's name from its directory.
 * @hime5 y8.markdown.skill-file
 */
export const SKILL_FILE = /(?:^|\/)skills\/(?<name>[^/]+)\/SKILL\.md$/u;

/**
 * Cache of skill names per project file lister, so they are found once per lint run.
 * @hime5 y8.markdown.skill-names-by
 */
const skillNamesBy = new WeakMap<RuleContext["filesUnder"], readonly string[]>();

/** Lists the names of all skills in the project from their SKILL.md paths. */
const skillNamesOf = (filesUnder: RuleContext["filesUnder"]): readonly string[] =>
  pipe(
    filesUnder(""),
    Arr.flatMap((path) =>
      pipe(
        Option.fromNullishOr(SKILL_FILE.exec(path)),
        Option.flatMap((match) => Option.fromNullishOr(match.groups)),
        Option.flatMap((groups) => Option.fromNullishOr(groups["name"])),
        Option.toArray,
      ),
    ),
    Arr.dedupe,
  );

/** Skill names in the project, computed once and then served from the cache. */
export const skillNamesIn = ({ filesUnder }: RuleContext): readonly string[] =>
  skillNamesBy.getOrInsertComputed(filesUnder, () => skillNamesOf(filesUnder));

/** Tells whether a package manifest is a public, named package. */
export const isPublished = (data: Readonly<Record<string, unknown>>): boolean =>
  data["private"] !== true && Predicate.isString(data["name"]);
