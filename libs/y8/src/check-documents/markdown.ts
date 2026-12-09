import { groupedUnder } from "@r_masseater/lint-host/collections";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";

import type { MarkdownNode, RuleContext } from "#/config/index.ts";
import { TAG } from "#/native/index.ts";

/** @hime5 y8.markdown.separator */
const SEPARATOR = "/";

/** @hime5 y8.markdown.parent */
const PARENT = "..";

/** @hime5 y8.markdown.current */
const CURRENT = ".";

/** @hime5 y8.markdown.scheme */
const SCHEME = /^[a-z][a-z\d+.-]*:/iu;

/** @hime5 y8.markdown.protocol-relative */
const PROTOCOL_RELATIVE = "//";

/** @hime5 y8.markdown.suffix */
const SUFFIX = /[#?].*$/u;

/** @hime5 y8.markdown.backticks */
const BACKTICKS = /^`+|`+$/gu;

/** @hime5 y8.markdown.sentence-end */
const SENTENCE_END = /[.!?。！？](?=\s|$)/gu;

/** @hime5 y8.markdown.title-level */
const TITLE_LEVEL = 1;

/** @hime5 y8.markdown.section-level */
const SECTION_LEVEL = 2;

/** @hime5 y8.markdown.one */
const ONE = 1;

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

/** @hime5 y8.markdown.html-images */
const HTML_IMAGES = /^(?:\s*<img\b[^>]*>)+\s*$/iu;

export const isImageBlock =
  (context: RuleContext) =>
  (node: MarkdownNode): boolean =>
    isBadge(node) || (node.type === TAG.htmlBlock && HTML_IMAGES.test(context.textOf(node)));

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

export const linksOf = nodesWhere((node) => node.type === TAG.link || node.type === TAG.image);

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
      onSome: (parent) => parent.type === TAG.codeBlock || isInCode(parent),
    }),
  );

export const proseNodes = nodesWhere((node) => node.type === TAG.text && !isInCode(node));

/** @hime5 y8.markdown.skill-file */
export const SKILL_FILE = /(?:^|\/)skills\/(?<name>[^/]+)\/SKILL\.md$/u;

/** @hime5 y8.markdown.skill-names-by */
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
