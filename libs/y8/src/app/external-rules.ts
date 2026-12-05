import { Array as Arr, Effect, Option, pipe } from "effect";

import type { Resolved } from "#/entities/rule/index.ts";
import { applyDirectives } from "#/features/apply-directives/index.ts";
import { pluginDiagnosticsOf } from "#/features/map-plugin-diagnostics/index.ts";
import { runScriptRules } from "#/features/run-rules/index.ts";
import type { Diagnostic, Project, Y8Config } from "#/shared/config/index.ts";
import { sourceView } from "#/shared/native/index.ts";
import type { NativeResult, SourceView } from "#/shared/native/index.ts";

import { fromNative } from "./native-diagnostics.ts";

const viewOf = (result: NativeResult): Option.Option<SourceView> =>
  pipe(Option.fromNullishOr(result.source), Option.map(sourceView));

const scriptedOne =
  (resolved: Resolved, project: Project) =>
  (result: NativeResult): readonly Diagnostic[] =>
    pipe(
      viewOf(result),
      Option.map((source) =>
        runScriptRules({
          path: result.path,
          source,
          rules: resolved.scripts,
          project,
        }),
      ),
      Option.getOrElse((): readonly Diagnostic[] => []),
    );

export const externalDiagnostics = Effect.fn("y8.external")(function* externalDiagnostics(input: {
  readonly results: readonly NativeResult[];
  readonly resolved: Resolved;
  readonly project: Project;
  readonly config: Y8Config;
}) {
  const { results, resolved, project, config } = input;
  const scripted = yield* Effect.sync(() =>
    pipe(results, Arr.flatMap(scriptedOne(resolved, project))),
  ).pipe(
    Effect.withSpan("y8.script_rules", {
      attributes: { "y8.files": results.length, "y8.rules": resolved.scripts.length },
    }),
  );
  const plugins = pipe(results, Arr.flatMap(pluginDiagnosticsOf));
  return yield* applyDirectives({
    results,
    external: [...scripted, ...plugins],
    options: {
      inlineConfig: config.inlineConfig ?? true,
      reportUnusedDirectives: config.reportUnusedDirectives ?? false,
    },
    toDiagnostic: fromNative,
  });
});
