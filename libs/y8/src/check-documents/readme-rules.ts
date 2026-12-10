import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import { minimatch } from "minimatch";

import {
  descendants,
  externalDestinationOf,
  directoryOf,
  isPublished,
  joinPath,
  isImageBlock,
  leadingBlocks,
  linksOf,
  localTargetOf,
  plainText,
  proseNodes,
  sectionsOf,
  sentenceCount,
  titleOf,
} from "#/check-documents/markdown.ts";
import type { Section } from "#/check-documents/markdown.ts";
import { numberOption } from "#/check-documents/options.ts";
import { bannedHeading, maxLines, titleRule } from "#/check-documents/shapes.ts";
import type { MarkdownNode, PackageManifest, Rule, RuleContext } from "#/config/index.ts";
import { TAG } from "#/native/index.ts";
import { defineRule } from "#/rule/index.ts";

/** @hime5 y8.readme-rules.summary-sentences */
const SUMMARY_SENTENCES = 2;

/** @hime5 y8.readme-rules.readme-lines */
const README_LINES = 150;

/** @hime5 y8.readme-rules.one */
const ONE = 1;

/** @hime5 y8.readme-rules.separator */
const SEPARATOR = "/";

/** @hime5 y8.readme-rules.docs-keywords */
const DOCS_KEYWORDS = ["doc", "guide", "ドキュメント"] as const;

/** @hime5 y8.readme-rules.skills-keywords */
const SKILLS_KEYWORDS = ["skill", "スキル"] as const;

/** @hime5 y8.readme-rules.skill-file */
const SKILL_FILE = "SKILL.md";

const isSkillFile = (path: string): boolean =>
  path === SKILL_FILE || Str.endsWith(`${SEPARATOR}${SKILL_FILE}`)(path);

/** @hime5 y8.readme-rules.project-doc-headings */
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

/** @hime5 y8.readme-rules.project-doc-prefixes */
const PROJECT_DOC_PREFIXES = ["contribut", "コントリビュー"] as const;

const hasDocsKeyword = (text: string): boolean => {
  const lower = Str.toLowerCase(text);
  return pipe(
    DOCS_KEYWORDS,
    Arr.some((keyword) => Str.includes(keyword)(lower)),
  );
};

const isSkillsHeading = (text: string): boolean => {
  const lower = Str.toLowerCase(text);
  return pipe(
    SKILLS_KEYWORDS,
    Arr.some((keyword) => Str.includes(keyword)(lower)),
  );
};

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

const isAlwaysShipped = (path: string): boolean => {
  if (Str.includes(SEPARATOR)(path)) {
    return false;
  }
  const lower = Str.toLowerCase(path);
  return (
    lower === "package.json" ||
    Str.startsWith("readme")(lower) ||
    Str.startsWith("license")(lower) ||
    Str.startsWith("licence")(lower)
  );
};

/** @hime5 y8.readme-rules.summary-types */
const SUMMARY_TYPES: readonly string[] = ["paragraph"];

const ownManifest = (context: RuleContext): Option.Option<PackageManifest> =>
  pipe(
    Option.fromNullishOr(context.manifest),
    Option.filter((manifest) => manifest.directory === directoryOf(context.filename)),
  );

const publishedManifest = (context: RuleContext): Option.Option<PackageManifest> =>
  pipe(
    ownManifest(context),
    Option.filter(({ data }) => isPublished(data)),
  );

const nameOf = (manifest: PackageManifest): Option.Option<string> =>
  pipe(Option.fromNullishOr(manifest.data["name"]), Option.filter(Predicate.isString));

/** @hime5 y8.readme-rules.readme-title */
export const readmeTitle: Rule = titleRule({
  description: "A README opens with one title, which is the package name when published",
  expected: (context) => Option.flatMap(publishedManifest(context), nameOf),
});

/** @hime5 y8.readme-rules.readme-summary */
export const readmeSummary: Rule = defineRule({
  meta: { description: "One or two sentences right after the title say what the package is" },
  create: (context) => ({
    document: (): void => {
      if (Option.isNone(titleOf(context))) {
        return;
      }
      const max = numberOption({ key: "sentences", fallback: SUMMARY_SENTENCES })(context);
      const next = pipe(
        leadingBlocks(context),
        Arr.drop(ONE),
        Arr.dropWhile((node) => node.type === TAG.blockQuote || isImageBlock(context)(node)),
        Arr.head,
      );
      const isSummary = pipe(
        next,
        Option.exists(
          (node) =>
            Arr.contains(SUMMARY_TYPES, node.type) &&
            sentenceCount(plainText(context)(node)) <= max,
        ),
      );
      if (!isSummary) {
        context.report({
          line: ONE,
          message: `Put a summary of at most ${String(max)} sentences right after the title`,
        });
      }
    },
  }),
});

const isDocsLink =
  (context: RuleContext) =>
  (node: MarkdownNode): boolean =>
    node.type === TAG.link &&
    pipe(
      externalDestinationOf(node),
      Option.exists(
        (destination) => hasDocsKeyword(destination) || hasDocsKeyword(plainText(context)(node)),
      ),
    );

/** @hime5 y8.readme-rules.readme-usage */
export const readmeUsage: Rule = defineRule({
  meta: {
    description: "A published README shows how to start: a code block or a link to the docs",
  },
  create: (context) => ({
    document: (): void => {
      const nodes = descendants(context.root);
      const hasCode = pipe(
        nodes,
        Arr.some((node) => node.type === TAG.codeBlock),
      );
      const hasDocs = pipe(nodes, Arr.some(isDocsLink(context)));
      if (Option.isSome(publishedManifest(context)) && !hasCode && !hasDocs) {
        context.report({
          line: ONE,
          message: "Add a usage example or a link to the documentation",
        });
      }
    },
  }),
});

const shipsSkills = (context: RuleContext, manifest: PackageManifest): boolean =>
  pipe(context.filesUnder(joinPath(manifest.directory, "skills")), Arr.some(isSkillFile));

/** @hime5 y8.readme-rules.readme-agent-skills */
export const readmeAgentSkills: Rule = defineRule({
  meta: { description: "A package that ships agent skills says in its README how to load them" },
  create: (context) => ({
    document: (): void => {
      const missing = pipe(
        publishedManifest(context),
        Option.filter((manifest) => shipsSkills(context, manifest)),
        Option.filter(() =>
          pipe(
            proseNodes(context),
            Arr.every((node) => !isSkillsHeading(context.textOf(node))),
          ),
        ),
      );
      if (Option.isSome(missing)) {
        context.report({
          line: ONE,
          message: "The package ships agent skills; add a section that says how to load them",
        });
      }
    },
  }),
});

/** @hime5 y8.readme-rules.readme-api-section */
export const readmeApiSection: Rule = bannedHeading({
  pattern:
    /^(?:api|api reference|options|configuration|parameters|props|reference|オプション|設定項目|リファレンス)$/iu,
  description: "A README has no API or option reference that repeats the types",
  message: "README repeats the API; link the types or the docs instead",
});

/** @hime5 y8.readme-rules.readme-length */
export const readmeLength: Rule = maxLines({
  fallback: README_LINES,
  description: "A README stays short: the code and the docs hold the details",
});

/** @hime5 y8.readme-rules.readme-no-toc */
export const readmeNoToc: Rule = bannedHeading({
  pattern: /^(?:table of contents|contents|toc|目次)$/iu,
  description: "A README has no table of contents",
  message: "GitHub and npm already show an outline of the headings",
});

/** @hime5 y8.readme-rules.readme-no-feature-list */
export const readmeNoFeatureList: Rule = bannedHeading({
  pattern:
    /^(?:features|key features|why\b.*|motivation|benefits|特徴|機能一覧|主な機能|なぜ.*|動機)$/iu,
  description: "A README has no feature, why or motivation section",
  message: "the summary under the title already says what the package is for",
});

/** @hime5 y8.readme-rules.readme-no-requirements */
export const readmeNoRequirements: Rule = bannedHeading({
  pattern: /^(?:requirements|prerequisites|compatibility|動作環境|必要条件|前提条件|要件)$/iu,
  description: "A README has no requirements section",
  message: "engines and peerDependencies in package.json hold this",
});

/** @hime5 y8.readme-rules.readme-no-migration */
export const readmeNoMigration: Rule = bannedHeading({
  pattern: /^(?:migrat\w*.*|upgrad\w*.*|breaking changes|移行.*|アップグレード.*)$/iu,
  description: "A README has no migration section",
  message: "migration is left to the release notes",
});

const linkCount = (section: Section): number =>
  pipe(
    section.blocks,
    Arr.flatMap(descendants),
    Arr.filter((node) => node.type === TAG.link),
  ).length;

/** @hime5 y8.readme-rules.readme-no-inline-project-docs */
export const readmeNoInlineProjectDocs: Rule = defineRule({
  meta: { description: "Contributing, changelog and security sections hold at most one link" },
  create: (context) => ({
    document: (): void => {
      const found = pipe(
        sectionsOf(context),
        Arr.filter(({ heading }) => isProjectDocsHeading(heading.text)),
        Arr.filter((section) => section.blocks.length > ONE || linkCount(section) > ONE),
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

const filesOf = (manifest: PackageManifest): Option.Option<readonly string[]> =>
  pipe(
    Option.fromNullishOr(manifest.data["files"]),
    Option.filter((value): value is readonly unknown[] => Arr.isArray(value)),
    Option.map(Arr.filter(Predicate.isString)),
  );

const isShipped = (patterns: readonly string[], path: string): boolean =>
  isAlwaysShipped(path) ||
  pipe(
    patterns,
    Arr.some(
      (pattern) =>
        minimatch(path, pattern, { dot: true }) || minimatch(path, `${pattern}/**`, { dot: true }),
    ),
  );

const relativeTo = (directory: string, path: string): Option.Option<string> =>
  pipe(
    Option.liftPredicate(directory, Str.isNonEmpty),
    Option.match({
      onNone: () => Option.some(path),
      onSome: (base) =>
        pipe(
          Option.liftPredicate(path, Str.startsWith(`${base}${SEPARATOR}`)),
          Option.map(Str.slice(base.length + SEPARATOR.length)),
        ),
    }),
  );

/** @hime5 y8.readme-rules.readme-no-unshipped-links */
export const readmeNoUnshippedLinks: Rule = defineRule({
  meta: { description: "A published README links only files that the package ships" },
  create: (context) => ({
    document: (): void => {
      for (const manifest of Option.toArray(publishedManifest(context))) {
        for (const patterns of Option.toArray(filesOf(manifest))) {
          for (const node of linksOf(context)) {
            const target = pipe(localTargetOf(context)(node), Option.filter(context.exists));
            const unshipped = pipe(
              target,
              Option.filter((path) =>
                pipe(
                  relativeTo(manifest.directory, path),
                  Option.match({
                    onNone: () => true,
                    onSome: (inner) => !isShipped(patterns, inner),
                  }),
                ),
              ),
            );
            for (const path of Option.toArray(unshipped)) {
              context.report({
                node,
                message: `${path} is not in the npm package, so this link breaks on npmjs.com`,
              });
            }
          }
        }
      }
    },
  }),
});
