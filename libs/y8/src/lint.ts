import { listGitFiles, toolFailed } from "@r_masseater/vpa";
import type { Finding, ToolError, ToolServices } from "@r_masseater/vpa";
import type { ActiveRule, Lint, NativeRule } from "@r_masseater/vpa-lintframe";
import {
  callAddon,
  checkNative,
  encodeInput,
  isNativeRule,
  traceparent,
} from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { applyDirectives } from "#/apply-directives/apply.ts";
import type { Project, Rule } from "#/config/index.ts";
import { native } from "#/native/index.ts";
import type { ReadOutput } from "#/native/index.ts";
import { sourceView } from "#/native/source.ts";
import { readProject } from "#/read-project/index.ts";
import { runScriptRules } from "#/run-rules/index.ts";

/** @hime5 y8.lint.not-utf8-rule */
const NOT_UTF8_RULE = "y8/utf8";

/** @hime5 y8.lint.not-utf8-message */
const NOT_UTF8_MESSAGE = "The file is not valid UTF-8, so y8 cannot read it";

/** @hime5 y8.lint.own */
export interface Own {
  readonly inlineConfig?: boolean;
  readonly reportUnusedDirectives?: boolean;
}

/** @hime5 y8.lint.group-input */
interface GroupInput {
  readonly root: string;
  readonly own: Own;
  readonly project: Project;
}

type Active = ActiveRule<Rule | NativeRule>;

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
): Effect.Effect<readonly Finding[]> =>
  Effect.sync(() =>
    pipe(
      outputs,
      Arr.flatMap((output) =>
        pipe(
          Option.fromNullishOr(output.source),
          Option.map((source) =>
            runScriptRules({ path: output.path, source: sourceView(source), rules, project }),
          ),
          Option.getOrElse((): readonly Finding[] => []),
        ),
      ),
    ),
  ).pipe(
    Effect.withSpan("y8.script_rules", {
      attributes: { "y8.files": outputs.length, "y8.rules": rules.length },
    }),
  );

const lintGroup =
  (input: GroupInput) =>
  (group: {
    readonly files: readonly string[];
    readonly rules: readonly Active[];
  }): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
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
export const lint: Lint<Rule, Own> = ({ root, groups, settings }) =>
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
