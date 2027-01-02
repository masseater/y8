import { Option, Predicate, pipe } from "effect";
import { parse } from "yaml";

import type { Frontmatter } from "./rule.ts";

export const frontmatterOf = (yaml: string): Option.Option<Frontmatter> =>
  pipe(Option.liftThrowable((): unknown => parse(yaml))(), Option.filter(Predicate.isObject));
