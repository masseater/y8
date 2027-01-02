import { Option, Predicate, pipe } from "effect";
import { parse } from "yaml";

import { TAG } from "#/read-markdown/index.ts";
import type { MarkdownNode } from "#/read-markdown/index.ts";

import type { Frontmatter } from "./rule.ts";

export const frontmatterOf = (root: MarkdownNode): Option.Option<Frontmatter> =>
  pipe(
    Option.liftPredicate(root, (node) => node.type === TAG.document),
    Option.flatMapNullishOr(({ data }) => data.frontMatter),
    Option.flatMap(Option.liftThrowable((written): unknown => parse(written))),
    Option.filter(Predicate.isObject),
  );
