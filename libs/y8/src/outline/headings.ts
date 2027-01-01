import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";

import { TAG, descendants } from "#/native/index.ts";
import type { MarkdownNode, NodeOf } from "#/native/index.ts";
import { plainText } from "#/prose/index.ts";
import type { RuleContext } from "#/run-rules/index.ts";

/** @hime5 y8.headings.section-level */
const SECTION_LEVEL = 2;

/** @hime5 y8.headings.next */
const NEXT = 1;

type HeadingNode = NodeOf<typeof TAG.heading>;

/** @hime5 y8.headings.heading */
export interface Heading {
  readonly node: HeadingNode;
  readonly level: number;
  readonly text: string;
}

/** @hime5 y8.headings.section */
export interface Section {
  readonly heading: Heading;
  readonly blocks: readonly MarkdownNode[];
}

const isHeading = (node: MarkdownNode): node is HeadingNode => node.type === TAG.heading;

export const headingOf =
  (context: RuleContext) =>
  (node: HeadingNode): Heading => ({
    node,
    level: node.data.level,
    text: plainText(context)(node),
  });

export const headingsOf = (context: RuleContext): readonly Heading[] =>
  pipe(descendants(context.root), Arr.filter(isHeading), Arr.map(headingOf(context)));

export const subHeadingsOf = (context: RuleContext): readonly Heading[] =>
  pipe(
    headingsOf(context),
    Arr.filter(({ level }) => level >= SECTION_LEVEL),
  );

export const sectionLevel = (): number => SECTION_LEVEL;

const endsSectionOf =
  ({ level }: Heading) =>
  (node: MarkdownNode): boolean =>
    isHeading(node) && node.data.level <= level;

export const sectionsOf = (context: RuleContext): readonly Section[] => {
  const { children } = context.root;
  const sectionFrom =
    (index: number) =>
    (node: HeadingNode): Section => {
      const heading = headingOf(context)(node);
      const isInside = Predicate.not(endsSectionOf(heading));
      return {
        heading,
        blocks: pipe(children, Arr.drop(index + NEXT), Arr.takeWhile(isInside)),
      };
    };
  return pipe(
    children,
    Arr.flatMap((block, index) =>
      pipe(Option.liftPredicate(block, isHeading), Option.map(sectionFrom(index)), Option.toArray),
    ),
  );
};

export const matchesAny =
  (names: readonly string[]) =>
  (text: string): boolean =>
    pipe(
      names,
      Arr.some((name) => Str.toLowerCase(name) === Str.toLowerCase(text)),
    );

export const sectionNamed =
  (names: readonly string[]) =>
  (context: RuleContext): Option.Option<Section> =>
    pipe(
      sectionsOf(context),
      Arr.findFirst(
        ({ heading }) => heading.level === SECTION_LEVEL && matchesAny(names)(heading.text),
      ),
    );
