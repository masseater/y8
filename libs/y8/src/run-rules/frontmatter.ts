import { Option, Predicate, Record as Rec, pipe } from "effect";
import { parse } from "yaml";

import type { Frontmatter } from "#/config/index.ts";

/**
 * Matches a YAML block fenced by dashes at the very start of a document and captures its body.
 * @hime5 y8.frontmatter.block
 */
const BLOCK = /^---\r?\n(?<body>[\s\S]*?)\r?\n---(?:\r?\n|$)/u;

/** Parses YAML text, giving nothing when it is malformed instead of throwing. */
const parsed = (body: string): Option.Option<unknown> =>
  Option.liftThrowable((): unknown => parse(body))();

/** Reads the YAML metadata at the top of a Markdown document, if it has a valid block. */
export const frontmatterOf = (text: string): Frontmatter | undefined =>
  pipe(
    Option.fromNullishOr(BLOCK.exec(text)),
    Option.flatMap((match) => Option.fromNullishOr(match.groups)),
    Option.flatMap(Rec.get("body")),
    Option.flatMap(parsed),
    Option.filter(Predicate.isObject),
    Option.getOrUndefined,
  );
