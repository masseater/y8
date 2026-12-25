import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import { parseFragment } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";

import type { MarkdownNode, RuleContext } from "#/config/index.ts";
import { TAG } from "#/native/index.ts";

import { groupedUnder } from "./grouped-under.ts";
import { linkTarget } from "./paths.ts";

/** @hime5 y8.markdown.separator */
const SEPARATOR = "/";

/** @hime5 y8.markdown.protocol-relative */
const PROTOCOL_RELATIVE = "//";

/** @hime5 y8.markdown.backticks */
const BACKTICK = "`";

/** @hime5 y8.markdown.sentence-ends */
const SENTENCE_ENDS = ".!?";

/** @hime5 y8.markdown.japanese-sentence-ends */
const JAPANESE_SENTENCE_ENDS = "。！？";

/** @hime5 y8.markdown.sentence-goes-on */
const SENTENCE_GOES_ON = /^[\p{Close_Punctuation}。！？]/u;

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

const nodesBelow =
  (opens: (node: MarkdownNode) => boolean) =>
  (top: MarkdownNode): readonly MarkdownNode[] => {
    const found: MarkdownNode[] = [];
    const pending: MarkdownNode[] = Arr.reverse(top.children);
    while (Arr.isArrayNonEmpty(pending)) {
      const next = pending.pop() ?? top;
      found.push(next);
      const below = pipe(
        next.children,
        Arr.filter(() => opens(next)),
      );
      for (const child of Arr.reverse(below)) {
        pending.push(child);
      }
    }
    return found;
  };

const rememberedBy = <Value>(
  read: (node: MarkdownNode) => Value,
): ((node: MarkdownNode) => Value) => {
  const known = new WeakMap<MarkdownNode, Value>();
  return (node) => known.getOrInsertComputed(node, () => read(node));
};

export const descendants: (node: MarkdownNode) => readonly MarkdownNode[] = rememberedBy(
  nodesBelow(() => true),
);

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

export const sectionLevel = (): number => SECTION_LEVEL;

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

const isBlankText = (node: DefaultTreeAdapterTypes.ChildNode): boolean =>
  node.nodeName === "#text" && "value" in node && Str.isEmpty(Str.trim(node.value));

const holdsOnly =
  (name: string) =>
  (html: string): boolean => {
    const written = pipe(parseFragment(html).childNodes, Arr.filter(Predicate.not(isBlankText)));
    return (
      Arr.isArrayNonEmpty(written) &&
      pipe(
        written,
        Arr.every(({ nodeName }) => nodeName === name),
      )
    );
  };

const isHtmlOf = (name: string): ((context: RuleContext) => (node: MarkdownNode) => boolean) => {
  const isOnly = holdsOnly(name);
  return (context) => (node) => node.type === TAG.htmlBlock && isOnly(context.textOf(node));
};

const isHtmlImages = isHtmlOf("img");

const isHtmlComments = isHtmlOf("#comment");

export const isImageBlock =
  (context: RuleContext) =>
  (node: MarkdownNode): boolean =>
    isBadge(node) || isHtmlImages(context)(node);

export const leadingBlocks = (context: RuleContext): readonly MarkdownNode[] => {
  const isShown = Predicate.not(isHtmlComments(context));
  return pipe(context.root.children, Arr.filter(isShown), Arr.dropWhile(isBadge));
};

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

const endsSentence = (text: string, at: number): boolean => {
  const character = characterAt(text, at);
  const next = characterAt(text, at + ONE);
  return (
    (Str.includes(character)(SENTENCE_ENDS) && Str.isEmpty(Str.trim(next))) ||
    (Str.includes(character)(JAPANESE_SENTENCE_ENDS) && !SENTENCE_GOES_ON.test(next))
  );
};

export const sentenceCount = (text: string): number =>
  Math.max(
    ONE,
    pipe(
      Arr.makeBy(text.length, (at) => at),
      Arr.filter((at) => endsSentence(text, at)),
    ).length,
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
    pipe(internalDestinationOf(node), Option.flatMap(linkTarget(context.filename)));

const nodesOutsideCode = rememberedBy(nodesBelow((node) => node.type !== TAG.codeBlock));

export const proseNodes = ({ root }: RuleContext): readonly MarkdownNode[] =>
  pipe(
    nodesOutsideCode(root),
    Arr.filter((node) => node.type === TAG.text),
  );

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
