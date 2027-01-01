import { defineRule, linksOf, localTargetOf } from "@r_masseater/y8";
import { Option, Predicate, pipe } from "effect";

import type { Rule } from "#/y8-types.ts";

import { publishedManifest } from "./published-manifest.ts";
import { shippedBy } from "./shipped-files.ts";

/** @hime5 y8-rules.readme.no-unshipped-links */
export const readmeNoUnshippedLinks: Rule = defineRule({
  meta: {
    description: "A published README links only files that the package ships",
    readsOtherFiles: true,
  },
  create: (context) => ({
    document: (): void => {
      const shipped = pipe(
        publishedManifest(context),
        Option.flatMap((manifest) => shippedBy(context, manifest)),
      );
      for (const isShipped of Option.toArray(shipped)) {
        for (const node of linksOf(context)) {
          const unshipped = pipe(
            localTargetOf(context)(node),
            Option.filter(context.exists),
            Option.filter(Predicate.not(isShipped)),
          );
          for (const path of Option.toArray(unshipped)) {
            context.report({
              node,
              message: `${path} is not in the npm package, so this link breaks on npmjs.com`,
            });
          }
        }
      }
    },
  }),
});
