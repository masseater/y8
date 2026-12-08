import { callAddon, present, sortByPosition, traceparent } from "@r_masseater/lint-host";
import { Array as Arr, Effect, Option, pipe } from "effect";

import type { Diagnostic, Project, Y8Config } from "#/config/index.ts";
import { Y8Error, failedWith } from "#/errors.ts";
import { native } from "#/native/index.ts";
import type { NativeOptions } from "#/native/index.ts";
import { readProject } from "#/read-project/index.ts";
import { flattenConfig, groupByOverrides, resolve, unknownPlugins } from "#/rule/index.ts";
import type { FileGroup, Resolved } from "#/rule/index.ts";

import { externalDiagnostics } from "./external-rules.ts";
import { builtinOf } from "./native-diagnostics.ts";

/**
 * What a Markdown lint run needs: the repository root, the files to check, extra project files
 * rules may read, and the config.
 */
export interface LintInput {
  readonly root: string;
  readonly files: readonly string[];
  readonly projectFiles?: readonly string[];
  readonly config?: Y8Config;
}

/**
 * Folder under the root where the native linter keeps its results between runs.
 * @hime5 y8.lint.cache-directory
 */
const CACHE_DIRECTORY = "node_modules/.cache/y8";

/**
 * Tells whether the native side must return file text, because script rules, built-in plugins or
 * unused-directive reporting read it.
 */
const needsText = (resolved: Resolved, config: Y8Config): boolean =>
  Arr.isReadonlyArrayNonEmpty(resolved.scripts) ||
  Arr.isReadonlyArrayNonEmpty(resolved.builtins) ||
  Boolean(config.reportUnusedDirectives);

/**
 * Builds the options for the native addon from the resolved rules and config, passing the trace
 * parent and cache folder when present.
 */
const nativeOptions = (
  root: string,
  resolved: Resolved,
  config: Y8Config,
): Effect.Effect<NativeOptions> =>
  traceparent.pipe(
    Effect.map((parent): NativeOptions => ({
      config: resolved.core,
      inlineConfig: config.inlineConfig ?? true,
      reportUnusedDirectives: config.reportUnusedDirectives ?? false,
      keepTree: Arr.isReadonlyArrayNonEmpty(resolved.scripts),
      keepSource: needsText(resolved, config),
      ...present(parent, (value) => ({ traceparent: value })),
      root,
      plugins: resolved.builtins,
      ...present(Option.liftPredicate(config.cache ?? true, Boolean), () => ({
        cacheDir: `${root}/${CACHE_DIRECTORY}`,
      })),
    })),
  );

/** Fails early when rules refer to plugins that the config never registers. */
const checkPlugins = (config: Y8Config): Effect.Effect<void, Y8Error> =>
  Arr.match(unknownPlugins(config), {
    onEmpty: () => Effect.void,
    onNonEmpty: (names) =>
      Effect.fail(
        Y8Error.make({
          message: `rules name plugins that are not configured: ${Arr.join(names, ", ")}`,
        }),
      ),
  });

/**
 * Lints one group of files that share an override config, combining native and script-rule
 * findings.
 */
const lintGroup = (
  root: string,
  project: Project,
): ((group: FileGroup) => Effect.Effect<readonly Diagnostic[], Y8Error>) =>
  Effect.fn("y8.lint.group")(function* group(input: FileGroup) {
    const resolved = resolve(input.config);
    const options = yield* nativeOptions(root, resolved, input.config);
    const results = yield* callAddon({
      addon: native,
      name: "y8",
      files: input.files.length,
      call: (addon) => addon.lintPaths(root, input.files, options),
      failWith: failedWith,
    });
    const builtin = pipe(results, Arr.flatMap(builtinOf));
    const external = yield* externalDiagnostics({
      results,
      resolved,
      project,
      config: input.config,
    });
    return [...builtin, ...external];
  });

/**
 * Entry point of y8: flattens the config, reads the project, lints each override group in turn and
 * returns findings in position order.
 */
export const lint = Effect.fn("y8.lint")(function* lint(input: LintInput) {
  const config = flattenConfig(input.config ?? {});
  yield* checkPlugins(config);
  const project = yield* readProject({
    root: input.root,
    files: input.files,
    projectFiles: input.projectFiles ?? [],
  });
  const found = yield* Effect.forEach(
    groupByOverrides(config, input.files),
    lintGroup(input.root, project),
    { concurrency: 1 },
  );
  return sortByPosition<Diagnostic>(Arr.flatten(found));
});
