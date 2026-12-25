import { Option, Predicate, pipe } from "effect";
import { parse } from "yaml";

import type { Frontmatter } from "#/config/index.ts";

export const frontmatterOf = (yaml: string): Frontmatter | undefined =>
  pipe(
    Option.liftThrowable((): unknown => parse(yaml))(),
    Option.filter(Predicate.isObject),
    Option.getOrUndefined,
  );
