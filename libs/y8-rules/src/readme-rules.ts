import {
  tag,
  codeTextOf,
  defineRule,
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
  sectionsOf,
  sentenceCount,
  numberOption,
  titleOf,
} from "@r_masseater/y8";
import { Array as Arr, Option, Predicate, Schema, String as Str, pipe } from "effect";
import { parse } from "yaml";

import { bannedHeading, maxLines, titleRule } from "./shapes.ts";
import { shippedBy } from "./shipped-files.ts";

type MarkdownNode = Parameters<typeof descendants>[0];

type PackageManifest = NonNullable<
  Parameters<Parameters<typeof defineRule>[0]["create"]>[0]["manifest"]
>;

type Rule = Parameters<typeof defineRule>[0];

type RuleContext = Parameters<Parameters<typeof defineRule>[0]["create"]>[0];

type Section = ReturnType<typeof sectionsOf>[number];

/** @hime5 y8-rules.readme-rules.summary-sentences */
const SUMMARY_SENTENCES = 2;

/** @hime5 y8-rules.readme-rules.readme-lines */
const README_LINES = 150;

/** @hime5 y8-rules.readme-rules.one */
const ONE = 1;

/** @hime5 y8-rules.readme-rules.separator */
const SEPARATOR = "/";

/** @hime5 y8-rules.readme-rules.docs-words */
const DOCS_WORDS: ReadonlySet<string> = new Set(["guide", "guides", "documentation"]);

/** @hime5 y8-rules.readme-rules.docs-word-endings */
const DOCS_WORD_ENDINGS = ["doc", "docs"] as const;

/** @hime5 y8-rules.readme-rules.japanese-docs-word */
const JAPANESE_DOCS_WORD = "ドキュメント";

/** @hime5 y8-rules.readme-rules.between-words */
const BETWEEN_WORDS = /[^a-z\d]+/u;

/** @hime5 y8-rules.readme-rules.skill-file */
const SKILL_FILE = "SKILL.md";

const isSkillFile = (path: string): boolean =>
  path === SKILL_FILE || Str.endsWith(`${SEPARATOR}${SKILL_FILE}`)(path);

/** @hime5 y8-rules.readme-rules.project-doc-headings */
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

/** @hime5 y8-rules.readme-rules.project-doc-prefixes */
const PROJECT_DOC_PREFIXES = ["contribut", "コントリビュー"] as const;

const isDocsWord = (word: string): boolean =>
  DOCS_WORDS.has(word) ||
  pipe(
    DOCS_WORD_ENDINGS,
    Arr.some((ending) => Str.endsWith(ending)(word)),
  );

const namesDocs = (text: string): boolean =>
  Str.includes(JAPANESE_DOCS_WORD)(text) ||
  pipe(Str.split(Str.toLowerCase(text), BETWEEN_WORDS), Arr.some(isDocsWord));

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

/** @hime5 y8-rules.readme-rules.summary-types */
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

/** @hime5 y8-rules.readme-rules.readme-title */
export const readmeTitle: Rule = titleRule({
  description: "A README opens with one title, which is the package name when published",
  readsOtherFiles: true,
  expected: (context) => Option.flatMap(publishedManifest(context), nameOf),
});

/** @hime5 y8-rules.readme-rules.readme-summary */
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
        Arr.dropWhile((node) => node.type === tag().blockQuote || isImageBlock(context)(node)),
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
    node.type === tag().link &&
    pipe(
      externalDestinationOf(node),
      Option.exists((destination) => namesDocs(destination) || namesDocs(plainText(context)(node))),
    );

/** @hime5 y8-rules.readme-rules.readme-usage */
export const readmeUsage: Rule = defineRule({
  meta: {
    description: "A published README shows how to start: a code block or a link to the docs",
    readsOtherFiles: true,
  },
  create: (context) => ({
    document: (): void => {
      const nodes = descendants(context.root);
      const hasCode = pipe(
        nodes,
        Arr.some((node) => node.type === tag().codeBlock),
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

/** @hime5 y8-rules.readme-rules.loaded-skills */
const LoadedSkills = Schema.Struct({
  skills: Schema.Union([Schema.Literal(true), Schema.NonEmptyArray(Schema.NonEmptyString)]),
});

const codesIn = (context: RuleContext): readonly string[] =>
  pipe(
    descendants(context.root),
    Arr.flatMap((node) => {
      if (node.type === tag().codeBlock) {
        return [pipe(node.children, Arr.map(context.textOf), Arr.join(""))];
      }
      if (node.type === tag().code) {
        return [pipe(codeTextOf(context)(node), Str.replaceAll("\n", " "))];
      }
      return [];
    }),
  );

const yamlOf = Option.liftThrowable((code: string): unknown => parse(code, { logLevel: "error" }));

const loadsSkillsOf = (name: string): ((settings: unknown) => boolean) =>
  Schema.is(Schema.Struct({ permissions: Schema.Struct({ [name]: LoadedSkills }) }));

/** @hime5 y8-rules.readme-rules.readme-agent-skills */
export const readmeAgentSkills: Rule = defineRule({
  meta: {
    description:
      "A package that ships agent skills shows in its README the setting that loads them",
    readsOtherFiles: true,
  },
  create: (context) => ({
    document: (): void => {
      const untold = pipe(
        publishedManifest(context),
        Option.filter((manifest) => shipsSkills(context, manifest)),
        Option.flatMap(nameOf),
        Option.filter((name) =>
          pipe(
            codesIn(context),
            Arr.every((code) => !Option.exists(yamlOf(code), loadsSkillsOf(name))),
          ),
        ),
      );
      for (const name of Option.toArray(untold)) {
        context.report({
          line: ONE,
          message: `The README does not say how to load the agent skills of the package; tell readers to add \`permissions: { "${name}": { skills: true } }\` to \`pnpm-workspace.yaml\``,
        });
      }
    },
  }),
});

/** @hime5 y8-rules.readme-rules.readme-api-section */
export const readmeApiSection: Rule = bannedHeading({
  pattern:
    /^(?:api|api reference|options|configuration|parameters|props|reference|オプション|設定項目|リファレンス)$/iu,
  description: "A README has no API or option reference that repeats the types",
  message: "README repeats the API; link the types or the docs instead",
});

/** @hime5 y8-rules.readme-rules.readme-length */
export const readmeLength: Rule = maxLines({
  fallback: README_LINES,
  description: "A README stays short: the code and the docs hold the details",
});

/** @hime5 y8-rules.readme-rules.readme-no-toc */
export const readmeNoToc: Rule = bannedHeading({
  pattern: /^(?:table of contents|contents|toc|目次)$/iu,
  description: "A README has no table of contents",
  message: "GitHub and npm already show an outline of the headings",
});

/** @hime5 y8-rules.readme-rules.readme-no-feature-list */
export const readmeNoFeatureList: Rule = bannedHeading({
  pattern:
    /^(?:features|key features|why\b.*|motivation|benefits|特徴|機能一覧|主な機能|なぜ.*|動機)$/iu,
  description: "A README has no feature, why or motivation section",
  message: "the summary under the title already says what the package is for",
});

/** @hime5 y8-rules.readme-rules.readme-no-requirements */
export const readmeNoRequirements: Rule = bannedHeading({
  pattern: /^(?:requirements|prerequisites|compatibility|動作環境|必要条件|前提条件|要件)$/iu,
  description: "A README has no requirements section",
  message: "engines and peerDependencies in package.json hold this",
});

/** @hime5 y8-rules.readme-rules.readme-no-migration */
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

/** @hime5 y8-rules.readme-rules.readme-no-inline-project-docs */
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

/** @hime5 y8-rules.readme-rules.readme-no-unshipped-links */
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
