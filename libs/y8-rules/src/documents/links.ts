import {
  defineRule,
  destinationOf,
  internalDestinationOf,
  linksOf,
  localTargetOf,
} from "@r_masseater/y8";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { PATH_SEPARATOR } from "#/path-separator.ts";
import { referenceProblem } from "#/source-reference/index.ts";
import type { MarkdownNode, Rule, RuleContext } from "#/y8-types.ts";

type Fix = NonNullable<Parameters<RuleContext["report"]>[0]["fix"]>;

/** @hime5 y8-rules.links.backslash */
const BACKSLASH = "\\";

/** @hime5 y8-rules.links.link-destination-start */
const LINK_DESTINATION_START = /^(?:!?\[)?[ \t\n]*\]\([ \t\n]*<?/u;

/** @hime5 y8-rules.links.utf8 */
const UTF8 = new TextEncoder();

/** @hime5 y8-rules.links.link-target-exists */
export const linkTargetExists: Rule = defineRule({
  meta: {
    description: "A relative link or image points to a file in the repository",
    readsOtherFiles: true,
  },
  create: (context) => ({
    document: (): void => {
      for (const node of linksOf(context)) {
        for (const target of Option.toArray(localTargetOf(context)(node))) {
          if (!context.exists(target)) {
            context.report({ node, message: `Link target ${target} does not exist` });
          }
        }
      }
    },
  }),
});

/** @hime5 y8-rules.links.source-reference */
export const sourceReference: Rule = defineRule({
  meta: {
    description:
      "A github: or npm: link is written as github:<owner>/<repo>[/<path>][#<symbol>] or npm:<package>[@<version>]",
  },
  create: (context) => ({
    document: (): void => {
      for (const node of linksOf(context)) {
        const problem = pipe(destinationOf(node), Option.flatMap(referenceProblem));
        for (const message of Option.toArray(problem)) {
          context.report({ node, message });
        }
      }
    },
  }),
});

const hasBackslash = (node: MarkdownNode): boolean =>
  pipe(internalDestinationOf(node), Option.exists(Str.includes(BACKSLASH)));

const byteLength = (text: string): number => UTF8.encode(text).length;

const textEndOf = (node: MarkdownNode): number =>
  pipe(
    Arr.last(node.children),
    Option.match({
      onNone: () => node.start,
      onSome: ({ end }) => end,
    }),
  );

const forwardSlashed = (context: RuleContext, node: MarkdownNode): Option.Option<Fix> => {
  const textEnd = textEndOf(node);
  const rest = context.textOf({ start: textEnd, end: node.end });
  return Option.gen(function* fix() {
    const destination = yield* internalDestinationOf(node);
    const [opening] = yield* Str.match(LINK_DESTINATION_START)(rest);
    yield* Option.liftPredicate(rest, Str.startsWith(destination, opening.length));
    const start = textEnd + byteLength(opening);
    return {
      start,
      end: start + byteLength(destination),
      text: Str.replaceAll(BACKSLASH, PATH_SEPARATOR)(destination),
    };
  });
};

/** @hime5 y8-rules.links.link-forward-slash */
export const linkForwardSlash: Rule = defineRule({
  meta: { description: "Link paths use forward slashes" },
  create: (context) => ({
    document: (): void => {
      for (const node of pipe(linksOf(context), Arr.filter(hasBackslash))) {
        const message = String.raw`Use / instead of \ in link paths`;
        const fix = pipe(
          forwardSlashed(context, node),
          Option.match({ onNone: () => ({}), onSome: (edit) => ({ fix: edit }) }),
        );
        context.report({ node, message, ...fix });
      }
    },
  }),
});
