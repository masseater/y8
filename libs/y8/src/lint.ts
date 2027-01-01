import { toolFailed } from "@r_masseater/vpa";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { checkNative, isNativeRule } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";

import { fixPlacer, readDocuments } from "#/native/index.ts";
import type { ReadDocument, ToolError, ToolServices } from "#/native/index.ts";
import { readProject } from "#/read-project/index.ts";
import type { Project } from "#/read-project/index.ts";
import { runScriptRules } from "#/run-rules/index.ts";
import type { ActiveRule, Finding, Rule } from "#/run-rules/index.ts";
import type { OwnSchema } from "#/settings.ts";

type Lint = Parameters<typeof defineLinter<Rule, typeof OwnSchema.fields>>[0]["lint"];

type LintCall = Parameters<Lint>[0];

type Linted = ReturnType<Lint>;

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

const isToolError = (defect: unknown): defect is ToolError =>
  Predicate.isTagged(defect, "VpaError");

const failWithToolError = (defect: unknown): Effect.Effect<never, ToolError> =>
  pipe(
    Option.liftPredicate(defect, isToolError),
    Option.match({ onNone: () => Effect.die(defect), onSome: Effect.fail }),
  );

/** @hime5 y8.lint.group-input */
interface GroupInput {
  readonly root: string;
  readonly project: Project;
}

const isNative = (active: Active): active is ActiveRule<NativeRule> => isNativeRule(active.rule);

const isScript = (active: Active): active is ActiveRule<Rule> => !isNativeRule(active.rule);

const notUtf8In = (files: readonly ReadDocument[]): readonly Finding[] =>
  pipe(
    files,
    Arr.filter(({ text }) => Predicate.isUndefined(text)),
    Arr.map(({ path }) => ({
      rule: NOT_UTF8_RULE,
      file: path,
      line: 1,
      message: NOT_UTF8_MESSAGE,
    })),
  );

const nativeFindings = (
  { root }: GroupInput,
  files: readonly ReadDocument[],
  rules: readonly ActiveRule<NativeRule>[],
): Effect.Effect<readonly Finding[], ToolError> =>
  checkNative({
    root,
    files: pipe(
      files,
      Arr.flatMap(({ path, text }) =>
        pipe(
          Option.fromNullishOr(text),
          Option.map((value) => ({ path, text: value })),
          Option.toArray,
        ),
      ),
    ),
    read: {},
  })(rules).pipe(Effect.map(({ findings }) => findings));

const scriptFindings = (
  { project }: GroupInput,
  files: readonly ReadDocument[],
  rules: readonly ActiveRule<Rule>[],
): Effect.Effect<readonly Finding[], ToolError> =>
  Effect.gen(function* runScripts() {
    const placeFixes = yield* fixPlacer;
    const undeclared = new Set<string>();
    const findings = pipe(
      files,
      Arr.flatMap(({ path, text, document }) =>
        pipe(
          Option.toArray(document()),
          Arr.flatMap((opened) =>
            runScriptRules({
              path,
              placeFixes: (fixes) => placeFixes({ written: text ?? "", fixes }),
              document: opened,
              rules,
              project,
              noteUndeclared: (rule) => {
                undeclared.add(rule);
              },
            }),
          ),
        ),
      ),
    );
    return yield* Arr.match(Arr.fromIterable(undeclared), {
      onEmpty: () => Effect.succeed(findings),
      onNonEmpty: (ids) =>
        Effect.fail(toolFailed("y8")(`${UNDECLARED_READ}: ${Arr.join(ids, ", ")}`)),
    });
  }).pipe(
    Effect.catchDefect(failWithToolError),
    Effect.withSpan("y8.script_rules", {
      attributes: { "y8.files": files.length, "y8.rules": rules.length },
    }),
  );

const lintGroup =
  (input: GroupInput) =>
  (group: LintGroup): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
    Effect.gen(function* lintGroupOf() {
      const scripts = pipe(group.rules, Arr.filter(isScript));
      const files = yield* readDocuments(input.root, group.files, {
        tree: Arr.isReadonlyArrayNonEmpty(scripts),
      });
      const natives = yield* nativeFindings(input, files, pipe(group.rules, Arr.filter(isNative)));
      const scripted = yield* scriptFindings(input, files, scripts);
      return [...natives, ...scripted, ...notUtf8In(files)];
    });

/** @stability experimental */
export const lint = ({ root, groups }: LintCall): Linted =>
  Effect.gen(function* lintAll() {
    const project = yield* readProject({
      root,
      files: pipe(
        groups,
        Arr.flatMap(({ files }) => files),
      ),
    });
    const found = yield* Effect.forEach(groups, lintGroup({ root, project }), { concurrency: 1 });
    return { findings: Arr.flatten(found) };
  });
