import { Array as Arr, Option, String as Str, pipe } from "effect";

import {
  destinationOf,
  internalDestinationOf,
  linksOf,
  localTargetOf,
  proseNodes,
} from "#/check-documents/markdown.ts";
import { stringsOption } from "#/check-documents/options.ts";
import { referenceProblem } from "#/check-documents/source-reference.ts";
import type { MarkdownNode, Rule } from "#/config/index.ts";
import { defineRule } from "#/rule/index.ts";

/** @hime5 y8.general-rules.backslash Windows path separator that link paths must not use. */
const BACKSLASH = "\\";

/** @hime5 y8.general-rules.next-line Offset from a zero-based line index to the one-based line number reported. */
const NEXT_LINE = 1;

/** @hime5 y8.general-rules.local-path Absolute path inside a home folder on Linux, macOS or Windows, which leaks a personal machine. */
const LOCAL_PATH = /(?:^|[\s`'"(<[])(?:\/home\/[^/\s]+\/|\/Users\/[^/\s]+\/|[A-Za-z]:\\Users\\)/u;

/** @hime5 y8.general-rules.email Email address anywhere in a line. */
const EMAIL = /[\w.%+-]+@[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}/giu;

/** @hime5 y8.general-rules.placeholder Markers of unfinished writing, such as TODO, FIXME, TBD, WIP and coming soon. */
const PLACEHOLDER = /\b(?:TODO|FIXME|TBD|WIP)\b|\bcoming soon\b/u;

/** @hime5 y8.general-rules.default-allowed-emails Addresses allowed in documents unless configured otherwise, such as the git SSH user and commit trailers. */
const DEFAULT_ALLOWED_EMAILS: readonly string[] = ["git@github.com", "noreply@anthropic.com"];

const allowedEmails = stringsOption({ key: "allow", fallback: DEFAULT_ALLOWED_EMAILS });

/** @hime5 y8.general-rules.link-target-exists Rule that reports a relative link or image whose file is missing from the repository. */
export const linkTargetExists: Rule = defineRule({
  meta: { description: "A relative link or image points to a file in the repository" },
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

/** @hime5 y8.general-rules.source-reference Rule that reports github: and npm: links msch refs cannot look up. */
export const sourceReference: Rule = defineRule({
  meta: { description: "A github: or npm: link is written in the form msch refs can look up" },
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

/** @hime5 y8.general-rules.link-forward-slash Rule that reports link paths written with Windows separators. */
export const linkForwardSlash: Rule = defineRule({
  meta: { description: "Link paths use forward slashes" },
  create: (context) => ({
    document: (): void => {
      for (const node of pipe(linksOf(context), Arr.filter(hasBackslash))) {
        context.report({ node, message: String.raw`Use / instead of \ in link paths` });
      }
    },
  }),
});

/** @hime5 y8.general-rules.no-local-path Rule that reports absolute paths from a personal machine. */
export const noLocalPath: Rule = defineRule({
  meta: { description: "No absolute path from a personal machine" },
  create: (context) => ({
    document: (): void => {
      for (const [index, line] of context.lines.entries()) {
        if (LOCAL_PATH.test(line)) {
          context.report({
            line: index + NEXT_LINE,
            message: "Absolute path from a personal machine; use a path relative to the repository",
          });
        }
      }
    },
  }),
});

const emailsIn = (text: string): readonly string[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(EMAIL)(text)),
    Arr.map(([match]) => match),
  );

/** @hime5 y8.general-rules.no-email Rule that reports email addresses other than the allowed ones. */
export const noEmail: Rule = defineRule({
  meta: { description: "No email addresses" },
  create: (context) => ({
    document: (): void => {
      const allowed = allowedEmails(context);
      for (const [index, line] of context.lines.entries()) {
        const found = pipe(
          emailsIn(line),
          Arr.filter((email) => !Arr.contains(allowed, Str.toLowerCase(email))),
        );
        for (const email of found) {
          context.report({
            line: index + NEXT_LINE,
            message: `Email address ${email}; refer to the person another way`,
          });
        }
      }
    },
  }),
});

/** @hime5 y8.general-rules.no-placeholder Rule that reports unfinished-writing markers in prose outside code. */
export const noPlaceholder: Rule = defineRule({
  meta: { description: "No TODO, FIXME, TBD, WIP or coming soon outside code" },
  create: (context) => ({
    document: (): void => {
      const found = pipe(
        proseNodes(context),
        Arr.filter((node) => {
          const text = context.textOf(node);
          return PLACEHOLDER.test(text);
        }),
      );
      for (const node of found) {
        context.report({ node, message: "Placeholder text; open an issue for unfinished work" });
      }
    },
  }),
});
