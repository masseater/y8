import { listGitFiles, toolFailed } from "@r_masseater/vpa";
import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import {
  callAddon,
  checkNative,
  encodeInput,
  isNativeRule,
  traceparent,
} from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { applyDirectives } from "#/apply-directives/index.ts";
import type { Project, Rule } from "#/config/index.ts";
import { native, sourceView } from "#/native/index.ts";
import type { ReadOutput } from "#/native/index.ts";
import { readProject } from "#/read-project/index.ts";
import { runScriptRules } from "#/run-rules/index.ts";
import type { Own, OwnSchema } from "#/settings.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

type LintCall = Parameters<
  Parameters<typeof defineLinter<Rule, typeof OwnSchema.fields>>[0]["lint"]
>[0];

type LintGroup = LintCall["groups"][number];

type Active = LintGroup["rules"][number];

type ActiveRule<Given> = Omit<Active, "rule"> & Readonly<{ rule: Given }>;

type NativeRule = Parameters<ReturnType<typeof checkNative>>[0]["rule"];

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
  readonly own: Own;
  readonly project: Project;
}

const isNative = (active: Active): active is ActiveRule<NativeRule> => isNativeRule(active.rule);

const isScript = (active: Active): active is ActiveRule<Rule> => !isNativeRule(active.rule);

const notUtf8Of = (output: ReadOutput): Finding => ({
  rule: NOT_UTF8_RULE,
  file: output.path,
  line: 1,
  message: NOT_UTF8_MESSAGE,
});

const nativeFindings = (
  { root, own }: GroupInput,
  outputs: readonly ReadOutput[],
  rules: readonly ActiveRule<NativeRule>[],
): Effect.Effect<readonly Finding[], ToolError> =>
  Arr.match(rules, {
    onEmpty: () => Effect.succeed<readonly Finding[]>([]),
    onNonEmpty: (all) =>
      encodeInput({
        root,
        files: pipe(
          outputs,
          Arr.flatMap(({ path, text }) =>
            pipe(
              Option.fromNullishOr(text),
              Option.map((value) => ({ path, text: value })),
              Option.toArray,
            ),
          ),
        ),
        read: { inlineConfig: own.inlineConfig ?? true },
      }).pipe(
        Effect.flatMap((input) =>
          Effect.forEach(all, checkNative(input), { concurrency: 1 }).pipe(Effect.map(Arr.flatten)),
        ),
      ),
  });

const scriptFindings = (
  { project }: GroupInput,
  outputs: readonly ReadOutput[],
  rules: readonly ActiveRule<Rule>[],
): Effect.Effect<readonly Finding[], ToolError> =>
  Effect.suspend(() => {
    const undeclared = new Set<string>();
    const findings = pipe(
      outputs,
      Arr.flatMap((output) =>
        pipe(
          Option.fromNullishOr(output.source),
          Option.map((source) =>
            runScriptRules({
              path: output.path,
              written: output.text ?? "",
              source: sourceView(source),
              rules,
              project,
              noteUndeclared: (rule) => {
                undeclared.add(rule);
              },
            }),
          ),
          Option.getOrElse((): readonly Finding[] => []),
        ),
      ),
    );
    return Arr.match(Arr.fromIterable(undeclared), {
      onEmpty: () => Effect.succeed(findings),
      onNonEmpty: (ids) =>
        Effect.fail(toolFailed("y8")(`${UNDECLARED_READ}: ${Arr.join(ids, ", ")}`)),
    });
  }).pipe(
    Effect.withSpan("y8.script_rules", {
      attributes: { "y8.files": outputs.length, "y8.rules": rules.length },
    }),
  );

const lintGroup =
  (input: GroupInput) =>
  (group: LintGroup): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
    Effect.gen(function* lintGroupOf() {
      const scripts = pipe(group.rules, Arr.filter(isScript));
      const parent = yield* traceparent;
      const outputs = yield* callAddon({
        addon: native,
        name: "y8",
        files: group.files.length,
        call: (addon) =>
          addon.readSources(input.root, group.files, {
            keepTree: Arr.isReadonlyArrayNonEmpty(scripts),
            ...pipe(
              parent,
              Option.match({ onNone: () => ({}), onSome: (value) => ({ traceparent: value }) }),
            ),
          }),
        failWith: toolFailed,
      });
      const natives = yield* nativeFindings(
        input,
        outputs,
        pipe(group.rules, Arr.filter(isNative)),
      );
      const scripted = yield* scriptFindings(input, outputs, scripts);
      const settled = yield* applyDirectives({
        outputs,
        found: [...natives, ...scripted],
        options: {
          inlineConfig: input.own.inlineConfig ?? true,
          reportUnusedDirectives: input.own.reportUnusedDirectives ?? false,
        },
      });
      return [
        ...settled,
        ...pipe(
          outputs,
          Arr.filter(({ notUtf8 }) => notUtf8),
          Arr.map(notUtf8Of),
        ),
      ];
    });

/** @stability experimental */
export const lint = ({
  root,
  groups,
  settings,
}: LintCall): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Effect.gen(function* lintAll() {
    const projectFiles = yield* listGitFiles(root, []);
    const project = yield* readProject({
      root,
      files: pipe(
        groups,
        Arr.flatMap(({ files }) => files),
      ),
      projectFiles,
    });
    const found = yield* Effect.forEach(groups, lintGroup({ root, own: settings, project }), {
      concurrency: 1,
    });
    return Arr.flatten(found);
  });
