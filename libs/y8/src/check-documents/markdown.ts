import { groupedUnder } from "@r_masseater/lint-host/collections";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";

import type { MarkdownNode, RuleContext } from "#/config/index.ts";

/** @hime5 y8.markdown.separator Path separator used when joining and splitting repository paths. */
const SEPARATOR = "/";

/** @hime5 y8.markdown.parent Path segment that steps up one directory. */
const PARENT = "..";

/** @hime5 y8.markdown.current Path segment that refers to the same directory. */
const CURRENT = ".";

/** @hime5 y8.markdown.scheme URL scheme prefix that marks a link as external. */
const SCHEME = /^[a-z][a-z\d+.-]*:/iu;

/** @hime5 y8.markdown.protocol-relative Prefix of a protocol-relative URL, which also points outside the repository. */
const PROTOCOL_RELATIVE = "//";

/** @hime5 y8.markdown.suffix Fragment or query at the end of a link, stripped before resolving a local file. */
const SUFFIX = /[#?].*$/u;

/** @hime5 y8.markdown.backticks Backticks around inline code, stripped so headings compare by their plain words. */
const BACKTICKS = /^`+|`+$/gu;

/** @hime5 y8.markdown.sentence-end Sentence-ending punctuation in English and Japanese, used to count sentences. */
const SENTENCE_END = /[.!?。！？](?=\s|$)/gu;

/** @hime5 y8.markdown.title-level Heading depth of a document title, also assumed when a heading's depth is unknown. */
const TITLE_LEVEL = 1;

/** @hime5 y8.markdown.section-level Heading depth of top-level sections below the title. */
const SECTION_LEVEL = 2;

/** @hime5 y8.markdown.one Count of one, used for the block after the title, dropping a path's last part and the minimum sentence count. */
const ONE = 1;

export interface Heading {
  readonly node: MarkdownNode;
  readonly level: number;
  readonly text: string;
}

export interface Section {
  readonly heading: Heading;
  readonly blocks: readonly MarkdownNode[];
}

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

const isTextual = (node: MarkdownNode): boolean => node.type === "text" || node.type === "code";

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

const levelOf = (node: MarkdownNode): number =>
  pipe(
    Option.fromNullishOr(node.data["level"]),
    Option.filter(Predicate.isNumber),
    Option.getOrElse(() => TITLE_LEVEL),
  );

export const headingOf =
  (context: RuleContext) =>
  (node: MarkdownNode): Heading => ({
    node,
    level: levelOf(node),
    text: plainText(context)(node),
  });

export const headingsOf = (context: RuleContext): readonly Heading[] =>
  pipe(
    descendants(context.root),
    Arr.filter((node) => node.type === "heading"),
    Arr.map(headingOf(context)),
  );

export const subHeadingsOf = (context: RuleContext): readonly Heading[] =>
  pipe(
    headingsOf(context),
    Arr.filter(({ level }) => level >= SECTION_LEVEL),
  );

/** @hime5 y8.markdown.exported-section-level Exported heading depth of top-level sections for rules that look for sections. */
export const sectionLevel = SECTION_LEVEL;

const isHeadingAtMost =
  (level: number) =>
  (node: MarkdownNode): boolean =>
    node.type === "heading" && levelOf(node) <= level;

const asHeadingNode = (node: MarkdownNode): Option.Option<MarkdownNode> =>
  Option.liftPredicate(node, (block) => block.type === "heading");

const sectionsUnder = groupedUnder(asHeadingNode)((block: MarkdownNode, next: MarkdownNode) =>
  isHeadingAtMost(levelOf(block))(next),
);

export const sectionsOf = (context: RuleContext): readonly Section[] =>
  pipe(
    sectionsUnder(context.root.children),
    Arr.map(({ head, items }) => ({ heading: headingOf(context)(head), blocks: items })),
  );

export const matchesAny =
  (names: readonly string[]) =>
  (text: string): boolean =>
    pipe(
      names,
      Arr.some((name) => Str.toLowerCase(name) === Str.toLowerCase(text)),
    );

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

/** @hime5 y8.markdown.html-images HTML block made only of img tags, treated as an image block like a badge row. */
const HTML_IMAGES = /^(?:\s*<img\b[^>]*>)+\s*$/iu;

export const isImageBlock =
  (context: RuleContext) =>
  (node: MarkdownNode): boolean =>
    isBadge(node) || (node.type === "htmlBlock" && HTML_IMAGES.test(context.textOf(node)));

export const leadingBlocks = (context: RuleContext): readonly MarkdownNode[] =>
  pipe(context.root.children, Arr.dropWhile(isBadge));

export const titleOf = (context: RuleContext): Option.Option<Heading> =>
  pipe(
    Arr.head(leadingBlocks(context)),
    Option.filter((node) => node.type === "heading" && levelOf(node) === TITLE_LEVEL),
    Option.map((node) => headingOf(context)(node)),
  );

export const afterTitle = (context: RuleContext): Option.Option<MarkdownNode> =>
  Arr.get(leadingBlocks(context), ONE);

export const sentenceCount = (text: string): number =>
  Math.max(ONE, Arr.fromIterable(Str.matchAll(SENTENCE_END)(text)).length);

export const directoryOf = (file: string): string =>
  pipe(Str.split(file, SEPARATOR), Arr.dropRight(ONE), Arr.join(SEPARATOR));

export const joinPath = (...parts: readonly string[]): string =>
  pipe(parts, Arr.filter(Str.isNonEmpty), Arr.join(SEPARATOR));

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

const decoded = (path: string): string =>
  pipe(
    Option.liftThrowable(decodeURI)(path),
    Option.getOrElse(() => path),
  );

const isExternal = (destination: string): boolean =>
  SCHEME.test(destination) || Str.startsWith(PROTOCOL_RELATIVE)(destination);

export const destinationOf = (node: MarkdownNode): Option.Option<string> =>
  pipe(Option.fromNullishOr(node.data["destination"]), Option.filter(Predicate.isString));

export const externalDestinationOf = (node: MarkdownNode): Option.Option<string> =>
  pipe(destinationOf(node), Option.filter(isExternal));

export const internalDestinationOf = (node: MarkdownNode): Option.Option<string> =>
  pipe(
    destinationOf(node),
    Option.filter((destination) => !isExternal(destination)),
  );

const nodesWhere =
  (accepts: (node: MarkdownNode) => boolean) =>
  (context: RuleContext): readonly MarkdownNode[] =>
    pipe(descendants(context.root), Arr.filter(accepts));

export const linksOf = nodesWhere((node) => node.type === "link" || node.type === "image");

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

const isInCode = (node: MarkdownNode): boolean =>
  pipe(
    Option.fromNullishOr(node.parent),
    Option.match({
      onNone: () => false,
      onSome: (parent) => parent.type === "codeBlock" || isInCode(parent),
    }),
  );

export const proseNodes = nodesWhere((node) => node.type === "text" && !isInCode(node));

/** @hime5 y8.markdown.skill-file Path of a skill's entry file, capturing the skill's name from its directory. */
export const SKILL_FILE = /(?:^|\/)skills\/(?<name>[^/]+)\/SKILL\.md$/u;

/** @hime5 y8.markdown.skill-names-by Cache of skill names per project file lister, so they are found once per lint run. */
const skillNamesBy = new WeakMap<RuleContext["filesUnder"], readonly string[]>();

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

export const skillNamesIn = ({ filesUnder }: RuleContext): readonly string[] =>
  skillNamesBy.getOrInsertComputed(filesUnder, () => skillNamesOf(filesUnder));

export const isPublished = (data: Readonly<Record<string, unknown>>): boolean =>
  data["private"] !== true && Predicate.isString(data["name"]);
