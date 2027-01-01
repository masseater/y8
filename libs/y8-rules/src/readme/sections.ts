import { defineRule, descendants, sectionsOf, tag } from "@r_masseater/y8";
import { Array as Arr, String as Str, pipe } from "effect";

import { bannedHeading, maxLines } from "#/rule-builders/index.ts";
import type { Rule } from "#/y8-types.ts";

type Section = ReturnType<typeof sectionsOf>[number];

/** @hime5 y8-rules.readme.lines */
const README_LINES = 150;

/** @hime5 y8-rules.readme.max-project-doc-blocks */
const MAX_PROJECT_DOC_BLOCKS = 1;

/** @hime5 y8-rules.readme.max-project-doc-links */
const MAX_PROJECT_DOC_LINKS = 1;

/** @hime5 y8-rules.readme.project-doc-headings */
const PROJECT_DOC_HEADINGS = new Set([
  "changelog",
  "change log",
  "security",
  "code of conduct",
  "貢献",
  "変更履歴",
  "セキュリティ",
  "行動規範",
]);

/** @hime5 y8-rules.readme.project-doc-prefixes */
const PROJECT_DOC_PREFIXES = ["contribut", "コントリビュー"] as const;

const isProjectDocsHeading = (text: string): boolean => {
  const lower = Str.toLowerCase(text);
  if (PROJECT_DOC_HEADINGS.has(lower)) {
    return true;
  }
  return pipe(
    PROJECT_DOC_PREFIXES,
    Arr.some((prefix) => Str.startsWith(prefix)(lower)),
  );
};

/** @hime5 y8-rules.readme.api-section */
export const readmeApiSection: Rule = bannedHeading({
  pattern:
    /^(?:api|api reference|options|configuration|parameters|props|reference|オプション|設定項目|リファレンス)$/iu,
  description: "A README has no API or option reference that repeats the types",
  message: "README repeats the API; link the types or the docs instead",
});

/** @hime5 y8-rules.readme.length */
export const readmeLength: Rule = maxLines({
  fallback: README_LINES,
  description: "A README stays short: the code and the docs hold the details",
});

/** @hime5 y8-rules.readme.no-toc */
export const readmeNoToc: Rule = bannedHeading({
  pattern: /^(?:table of contents|contents|toc|目次)$/iu,
  description: "A README has no table of contents",
  message: "GitHub and npm already show an outline of the headings",
});

/** @hime5 y8-rules.readme.no-feature-list */
export const readmeNoFeatureList: Rule = bannedHeading({
  pattern:
    /^(?:features|key features|why\b.*|motivation|benefits|特徴|機能一覧|主な機能|なぜ.*|動機)$/iu,
  description: "A README has no feature, why or motivation section",
  message: "the summary under the title already says what the package is for",
});

/** @hime5 y8-rules.readme.no-requirements */
export const readmeNoRequirements: Rule = bannedHeading({
  pattern: /^(?:requirements|prerequisites|compatibility|動作環境|必要条件|前提条件|要件)$/iu,
  description: "A README has no requirements section",
  message: "engines and peerDependencies in package.json hold this",
});

/** @hime5 y8-rules.readme.no-migration */
export const readmeNoMigration: Rule = bannedHeading({
  pattern: /^(?:migrat\w*.*|upgrad\w*.*|breaking changes|移行.*|アップグレード.*)$/iu,
  description: "A README has no migration section",
  message: "migration is left to the release notes",
});

const linkCount = (section: Section): number =>
  pipe(
    section.blocks,
    Arr.flatMap(descendants),
    Arr.filter((node) => node.type === tag().link),
  ).length;

/** @hime5 y8-rules.readme.no-inline-project-docs */
export const readmeNoInlineProjectDocs: Rule = defineRule({
  meta: { description: "Contributing, changelog and security sections hold at most one link" },
  create: (context) => ({
    document: (): void => {
      const found = pipe(
        sectionsOf(context),
        Arr.filter(({ heading }) => isProjectDocsHeading(heading.text)),
        Arr.filter(
          (section) =>
            section.blocks.length > MAX_PROJECT_DOC_BLOCKS ||
            linkCount(section) > MAX_PROJECT_DOC_LINKS,
        ),
      );
      for (const section of found) {
        context.report({
          node: section.heading.node,
          message: `${section.heading.text}: link to the file instead of writing it here`,
        });
      }
    },
  }),
});
