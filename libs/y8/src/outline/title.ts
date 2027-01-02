import { Array as Arr, Option, pipe } from "effect";

import { TAG } from "#/read-markdown/index.ts";
import type { MarkdownNode } from "#/read-markdown/index.ts";
import type { RuleContext } from "#/run-rules/index.ts";

import { headingOf } from "./headings.ts";
import type { Heading } from "./headings.ts";
import { leadingBlocks } from "./leading-blocks.ts";

/** @hime5 y8.title.title-level */
const TITLE_LEVEL = 1;

/** @hime5 y8.title.after-title */
const AFTER_TITLE = 1;

export const titleOf = (context: RuleContext): Option.Option<Heading> =>
  pipe(
    Arr.head(leadingBlocks(context)),
    Option.filter((node) => node.type === TAG.heading),
    Option.filter(({ data }) => data.level === TITLE_LEVEL),
    Option.map(headingOf),
  );

export const afterTitle = (context: RuleContext): Option.Option<MarkdownNode> =>
  Arr.get(leadingBlocks(context), AFTER_TITLE);
