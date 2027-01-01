import { Array as Arr, Option, String as Str, pipe } from "effect";

import { TAG, descendants } from "#/native/index.ts";
import type { MarkdownNode, NodeOf } from "#/native/index.ts";
import type { RuleContext } from "#/run-rules/index.ts";

import { linkTarget } from "./link-target.ts";

/** @hime5 y8.destinations.link-data */
type LinkData = NodeOf<typeof TAG.link | typeof TAG.image>["data"];

/** @hime5 y8.destinations.protocol-relative */
const PROTOCOL_RELATIVE = "//";

/** @hime5 y8.destinations.implied-schemes */
const IMPLIED_SCHEMES: Readonly<Partial<Record<LinkData["link"], string>>> = { email: "mailto:" };

const isExternal = (destination: string): boolean =>
  URL.canParse(destination) || Str.startsWith(PROTOCOL_RELATIVE)(destination);

const isLink = (node: MarkdownNode): node is NodeOf<typeof TAG.link | typeof TAG.image> =>
  node.type === TAG.link || node.type === TAG.image;

export const destinationIn = ({ link, destination }: LinkData): string =>
  `${IMPLIED_SCHEMES[link] ?? ""}${destination}`;

export const destinationOf = (node: MarkdownNode): Option.Option<string> =>
  pipe(
    Option.liftPredicate(node, isLink),
    Option.map(({ data }) => destinationIn(data)),
  );

export const externalDestinationOf = (node: MarkdownNode): Option.Option<string> =>
  pipe(destinationOf(node), Option.filter(isExternal));

export const internalDestinationOf = (node: MarkdownNode): Option.Option<string> =>
  pipe(
    destinationOf(node),
    Option.filter((destination) => !isExternal(destination)),
  );

export const linksOf = ({ root }: RuleContext): readonly MarkdownNode[] =>
  pipe(descendants(root), Arr.filter(isLink));

export const localTargetOf =
  (context: RuleContext) =>
  (node: MarkdownNode): Option.Option<string> =>
    pipe(internalDestinationOf(node), Option.flatMap(linkTarget(context.filename)));
