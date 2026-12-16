import { groupedUnder } from "@r_masseater/lint-host/collections";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import { parseFragment } from "parse5";

import type { MarkdownNode, RuleContext } from "#/config/index.ts";
import { TAG } from "#/native/index.ts";

/** @hime5 y8.markdown.separator */
const SEPARATOR = "/";

/** @hime5 y8.markdown.parent */
const PARENT = "..";

/** @hime5 y8.markdown.current */
const CURRENT = ".";

/** @hime5 y8.markdown.protocol-relative */
const PROTOCOL_RELATIVE = "//";

const stripSuffix = (destination: string): string =>
  pipe(
    Str.split(destination, "#"),
    Arr.head,
    Option.getOrElse(() => ""),
    (withoutHash) =>
      pipe(
        Str.split(withoutHash, "?"),
        Arr.head,
        Option.getOrElse(() => ""),
      ),
  );

/** @hime5 y8.markdown.backticks */
const BACKTICK = "`";

/** @hime5 y8.markdown.sentence-ends */
const SENTENCE_ENDS = ".!?。！？";

/** @hime5 y8.markdown.title-level */
const TITLE_LEVEL = 1;

/** @hime5 y8.markdown.section-level */
const SECTION_LEVEL = 2;

/** @hime5 y8.markdown.one */
const ONE = 1;

const stripEdgeBackticks = (text: string): string => {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === BACKTICK) {
    start += ONE;
  }
  while (end > start && text[end - ONE] === BACKTICK) {
    end -= ONE;
  }
  return Str.slice(start, end)(text);
};

/** @hime5 y8.markdown.heading */
export interface Heading {
  readonly node: MarkdownNode;
  readonly level: number;
  readonly text: string;
}

/** @hime5 y8.markdown.section */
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

const isTextual = (node: MarkdownNode): boolean => node.type === TAG.text || node.type === TAG.code;

export const codeTextOf =
  (context: RuleContext) =>
  (node: MarkdownNode): string =>
    stripEdgeBackticks(context.textOf(node));

export const plainText =
  (context: RuleContext) =>
  (node: MarkdownNode): string =>
    pipe(
      descendants(node),
      Arr.filter(isTextual),
      Arr.map(codeTextOf(context)),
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
    Arr.filter((node) => node.type === TAG.heading),
    Arr.map(headingOf(context)),
  );

export const subHeadingsOf = (context: RuleContext): readonly Heading[] =>
  pipe(
    headingsOf(context),
    Arr.filter(({ level }) => level >= SECTION_LEVEL),
  );

/** @hime5 y8.markdown.exported-section-level */
export const sectionLevel = SECTION_LEVEL;

const isHeadingAtMost =
  (level: number) =>
  (node: MarkdownNode): boolean =>
    node.type === TAG.heading && levelOf(node) <= level;

const asHeadingNode = (node: MarkdownNode): Option.Option<MarkdownNode> =>
  Option.liftPredicate(node, (block) => block.type === TAG.heading);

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
  node.type === TAG.paragraph &&
  pipe(
    descendants(node),
    Arr.some((child) => child.type === TAG.image),
  ) &&
  pipe(
    descendants(node),
    Arr.every((child) =>
      pipe(
        [TAG.image, TAG.link, TAG.text, TAG.softBreak],
        Arr.some((type) => type === child.type),
      ),
    ),
  );

const isHtmlImages = (html: string): boolean => {
  const { childNodes } = parseFragment(html);
  let hasImage = false;
  for (const child of childNodes) {
    if (child.nodeName === "img") {
      hasImage = true;
    } else if (!(
      child.nodeName === "#text" &&
      "value" in child &&
      Str.isEmpty(Str.trim(child.value))
    )) {
      return false;
    }
  }
  return hasImage;
};

export const isImageBlock =
  (context: RuleContext) =>
  (node: MarkdownNode): boolean =>
    isBadge(node) || (node.type === TAG.htmlBlock && isHtmlImages(context.textOf(node)));

export const leadingBlocks = (context: RuleContext): readonly MarkdownNode[] =>
  pipe(context.root.children, Arr.dropWhile(isBadge));

export const titleOf = (context: RuleContext): Option.Option<Heading> =>
  pipe(
    Arr.head(leadingBlocks(context)),
    Option.filter((node) => node.type === TAG.heading && levelOf(node) === TITLE_LEVEL),
    Option.map((node) => headingOf(context)(node)),
  );

export const afterTitle = (context: RuleContext): Option.Option<MarkdownNode> =>
  Arr.get(leadingBlocks(context), ONE);

export const characterAt = (text: string, at: number): string =>
  pipe(
    text,
    Str.charAt(at),
    Option.getOrElse(() => ""),
  );

const endsSentence = (text: string, at: number): boolean =>
  Str.includes(characterAt(text, at))(SENTENCE_ENDS) &&
  Str.isEmpty(Str.trim(characterAt(text, at + ONE)));

export const sentenceCount = (text: string): number =>
  Math.max(
    ONE,
    pipe(
      Arr.makeBy(text.length, (at) => at),
      Arr.filter((at) => endsSentence(text, at)),
    ).length,
  );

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
  URL.canParse(destination) || Str.startsWith(PROTOCOL_RELATIVE)(destination);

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

export const linksOf = nodesWhere((node) => node.type === TAG.link || node.type === TAG.image);

export const localTargetOf =
  (context: RuleContext) =>
  (node: MarkdownNode): Option.Option<string> =>
    pipe(
      internalDestinationOf(node),
      Option.filter((destination) => !Str.startsWith(SEPARATOR)(destination)),
      Option.map((destination) => decoded(stripSuffix(destination))),
      Option.filter(Str.isNonEmpty),
      Option.flatMap((target) => normalized(joinPath(directoryOf(context.filename), target))),
    );

const isInCode = (node: MarkdownNode): boolean =>
  pipe(
    Option.fromNullishOr(node.parent),
    Option.match({
      onNone: () => false,
      onSome: (parent) => parent.type === TAG.codeBlock || isInCode(parent),
    }),
  );

export const proseNodes = nodesWhere((node) => node.type === TAG.text && !isInCode(node));

/** @hime5 y8.markdown.skill-file */
const SKILL_DIRECTORY = "skills";

/** @hime5 y8.markdown.skill-filename */
const SKILL_FILENAME = "SKILL.md";

/** @hime5 y8.markdown.skill-segments */
const SKILL_SEGMENTS = 3;

/** @hime5 y8.markdown.skill-name-offset */
const TWO = 2;

export const skillNameFromPath = (path: string): Option.Option<string> => {
  const parts = Str.split(path, SEPARATOR);
  if (parts.length < SKILL_SEGMENTS) {
    return Option.none();
  }
  const file = Arr.get(parts, parts.length - ONE);
  const name = Arr.get(parts, parts.length - TWO);
  const directory = Arr.get(parts, parts.length - SKILL_SEGMENTS);
  if (!Option.contains(file, SKILL_FILENAME) || !Option.contains(directory, SKILL_DIRECTORY)) {
    return Option.none();
  }
  return pipe(name, Option.filter(Str.isNonEmpty));
};

/** @hime5 y8.markdown.skill-names-by */
const skillNamesBy = new WeakMap<RuleContext["filesUnder"], readonly string[]>();

const skillNamesOf = (filesUnder: RuleContext["filesUnder"]): readonly string[] =>
  pipe(
    filesUnder(""),
    Arr.flatMap((path) => Option.toArray(skillNameFromPath(path))),
    Arr.dedupe,
  );

export const skillNamesIn = ({ filesUnder }: RuleContext): readonly string[] =>
  skillNamesBy.getOrInsertComputed(filesUnder, () => skillNamesOf(filesUnder));

export const isPublished = (data: Readonly<Record<string, unknown>>): boolean =>
  data["private"] !== true && Predicate.isString(data["name"]);
