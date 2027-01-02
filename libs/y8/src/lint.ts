import { toolFailed } from "@r_masseater/vpa";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { checkNative, isNativeRule } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";

import { openMarkdown } from "#/read-markdown/index.ts";
import type { OpenedMarkdown, ReadTree, ToolError, ToolServices } from "#/read-markdown/index.ts";
import { projectView, readProject } from "#/read-project/index.ts";
import type { ProjectFiles } from "#/read-project/index.ts";
import { runScriptRules } from "#/run-rules/index.ts";
import type { ActiveRule, Finding, Rule } from "#/run-rules/index.ts";
import type { OwnSchema } from "#/settings.ts";

type Lint = Parameters<typeof defineLinter<Rule, typeof OwnSchema.fields>>[0]["lint"];

type LintCall = Parameters<Lint>[0];

type LintGroup = LintCall["groups"][number];

type Active = LintGroup["rules"][number];

type NativeRule = Parameters<ReturnType<typeof checkNative>>[0][number]["rule"];

/** @hime5 y8.lint.not-utf8-rule */
const NOT_UTF8_RULE = "y8/utf8";

/** @hime5 y8.lint.not-utf8-message */
const NOT_UTF8_MESSAGE = "The file is not valid UTF-8, so y8 cannot read it";

/** @hime5 y8.lint.undeclared-read */
const UNDECLARED_READ =
  "Set readsOtherFiles: true in the meta of the rules that read other files, or y8 keeps their old findings when those files change";

/** @hime5 y8.lint.group-input */
interface GroupInput {
  readonly root: string;
  readonly project: ProjectFiles;
  readonly markdown: OpenedMarkdown;
}

type Found = Effect.Success<ReturnType<ReturnType<typeof checkNative>>>;

/** @hime5 y8.lint.found-in-file */
interface FoundInFile {
  readonly findings: readonly Finding[];
  readonly reads: readonly [string, readonly string[]];
}

/** @hime5 y8.lint.scripts */
interface Scripts {
  readonly project: ProjectFiles;
  readonly rules: readonly ActiveRule<Rule>[];
  readonly placeFixes: OpenedMarkdown["placeFixes"];
  readonly noteUndeclared: (rule: string) => void;
}

const isNative = (active: Active): active is ActiveRule<NativeRule> => isNativeRule(active.rule);

const isScript = (active: Active): active is ActiveRule<Rule> => !isNativeRule(active.rule);

const notUtf8In = (files: readonly ReadTree[]): readonly Finding[] =>
  pipe(
    files,
    Arr.filter(({ text }) => Option.isNone(text)),
    Arr.map(({ path }) => ({
      rule: NOT_UTF8_RULE,
      file: path,
      line: 1,
      message: NOT_UTF8_MESSAGE,
    })),
  );

const foundByNatives = (
  { root }: GroupInput,
  files: readonly ReadTree[],
  rules: readonly ActiveRule<NativeRule>[],
): ReturnType<ReturnType<typeof checkNative>> =>
  checkNative({
    root,
    files: pipe(
      files,
      Arr.flatMap(({ path, text }) =>
        pipe(
          text,
          Option.map((value) => ({ path, text: value })),
          Option.toArray,
        ),
      ),
    ),
    read: {},
  })(rules);

/** @hime5 y8.lint.no-findings */
const NO_FINDINGS: ReturnType<typeof runScriptRules> = Effect.succeed([]);

const foundIn =
  ({ project: files, rules, placeFixes, noteUndeclared }: Scripts) =>
  ({ path, text, document }: ReadTree): Effect.Effect<FoundInFile, ToolError> => {
    const project = projectView(files);
    return Option.match(Option.all([text, document()]), {
      onNone: () => NO_FINDINGS,
      onSome: ([written, opened]) =>
        runScriptRules({
          path,
          placeFixes: (fixes) => placeFixes(written, fixes),
          document: opened,
          rules,
          project,
          noteUndeclared,
        }),
    }).pipe(Effect.map((findings) => ({ findings, reads: [path, project.lookedAt()] })));
  };

const foundByScripts = Effect.fn(function* foundByScripts(
  { project, markdown: { placeFixes } }: GroupInput,
  files: readonly ReadTree[],
  rules: readonly ActiveRule<Rule>[],
): Effect.fn.Return<Found, ToolError> {
  yield* Effect.annotateCurrentSpan({ "y8.files": files.length, "y8.rules": rules.length });
  const undeclared = new Set<string>();
  const found = yield* Effect.forEach(
    files,
    foundIn({
      project,
      rules,
      placeFixes,
      noteUndeclared: (rule) => {
        undeclared.add(rule);
      },
    }),
    { concurrency: 1 },
  );
  if (Arr.isArrayNonEmpty(Arr.fromIterable(undeclared))) {
    return yield* toolFailed("y8")(`${UNDECLARED_READ}: ${Arr.join(undeclared, ", ")}`);
  }
  return {
    findings: pipe(
      found,
      Arr.flatMap(({ findings }) => findings),
    ),
    reads: Rec.fromEntries(
      pipe(
        found,
        Arr.map(({ reads }) => reads),
      ),
    ),
  };
});

const readsOfBoth = (natives: Found["reads"], scripts: Found["reads"]): Found["reads"] =>
  Rec.intersection(natives, scripts, (left, right) => [...left, ...right]);

const filesFor = (
  { root, markdown: { readTexts, readTrees } }: GroupInput,
  paths: readonly string[],
  scripts: readonly ActiveRule<Rule>[],
): Effect.Effect<readonly ReadTree[], ToolError> =>
  Arr.match(scripts, {
    onEmpty: () =>
      pipe(
        readTexts({ root, paths }),
        Effect.map(Arr.map((file) => ({ ...file, document: Option.none }))),
      ),
    onNonEmpty: () => readTrees({ root, paths }),
  });

const lintGroup = Effect.fn(function* lintGroup(
  input: GroupInput,
  group: LintGroup,
): Effect.fn.Return<Found, ToolError, ToolServices> {
  const scripts = pipe(group.rules, Arr.filter(isScript));
  const files = yield* filesFor(input, group.files, scripts);
  const natives = yield* foundByNatives(input, files, pipe(group.rules, Arr.filter(isNative)));
  const scripted = yield* foundByScripts(input, files, scripts);
  return {
    findings: [...natives.findings, ...scripted.findings, ...notUtf8In(files)],
    reads: readsOfBoth(natives.reads, scripted.reads),
  };
});

/** @stability experimental */
export const lint: Lint = Effect.fn(function* lint({ root, groups, listing }) {
  const project = yield* readProject({ root, listing });
  const markdown = yield* openMarkdown;
  const found = yield* Effect.forEach(
    groups,
    (group) => lintGroup({ root, project, markdown }, group),
    {
      concurrency: 1,
    },
  );
  return {
    findings: pipe(
      found,
      Arr.flatMap(({ findings }) => findings),
    ),
    reads: pipe(
      found,
      Arr.flatMap(({ reads }) => Rec.toEntries(reads)),
      Rec.fromEntries,
    ),
  };
});
