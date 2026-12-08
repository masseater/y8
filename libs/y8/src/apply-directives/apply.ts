import { callAddon, present } from "@r_masseater/lint-host";
import { Array as Arr, Effect, Option, pipe } from "effect";

import type { Diagnostic } from "#/config/index.ts";
import { failedWith } from "#/errors.ts";
import { native, nativeDiagnosticsIn, sourceView } from "#/native/index.ts";
import type {
  ExternalFinding,
  FinishInput,
  FinishOptions,
  FinishOutput,
  NativeDiagnostic,
  NativeResult,
} from "#/native/index.ts";

/**
 * A linted file whose suppression comments still need settling, with its source, the comments it
 * used and the outside findings on it.
 */
interface Target {
  readonly path: string;
  readonly text: string;
  readonly used: string;
  readonly findings: readonly Diagnostic[];
}

/**
 * Converts a finding from another linter into the form the native addon matches against suppression
 * comments.
 */
const findingOf = (diagnostic: Diagnostic): ExternalFinding => ({
  rule: diagnostic.rule,
  line: diagnostic.line,
  ...present(Option.fromNullishOr(diagnostic.column), (column) => ({ column })),
});

/**
 * Picks out a linted file that has suppression comments to settle, paired with the outside findings
 * reported on it.
 */
const targetOf =
  (external: readonly Diagnostic[]) =>
  (result: NativeResult): Option.Option<Target> =>
    Option.all({
      used: Option.fromNullishOr(result.directiveUse),
      source: Option.fromNullishOr(result.source),
    }).pipe(
      Option.map(({ used, source }) => ({
        path: result.path,
        text: sourceView(source).text(),
        used,
        findings: pipe(
          external,
          Arr.filter((diagnostic) => diagnostic.path === result.path),
        ),
      })),
    );

/** Builds what the native addon needs to settle the suppression comments of one file. */
const inputOf = ({ text, used, findings }: Target): FinishInput => ({
  text,
  used,
  findings: pipe(findings, Arr.map(findingOf)),
});

/** Outside findings of a file that no suppression comment silenced. */
const keptOf = (target: Target, output: FinishOutput): readonly Diagnostic[] =>
  pipe(
    target.findings,
    Arr.filter((_finding, index) => !(output.suppressed[index] ?? false)),
  );

/**
 * Final findings of one file: those left unsuppressed plus a report for every suppression comment
 * nothing used.
 */
const settledOf =
  (toDiagnostic: (path: string) => (diagnostic: NativeDiagnostic) => Diagnostic) =>
  ([target, output]: readonly [Target, FinishOutput]): readonly Diagnostic[] => {
    const unused = pipe(nativeDiagnosticsIn(output.unused), Arr.map(toDiagnostic(target.path)));
    return Arr.appendAll(keptOf(target, output), unused);
  };

/**
 * Lets y8 suppression comments silence findings from other linters too and reports the comments
 * that silenced nothing.
 */
export const applyDirectives = Effect.fn("y8.directives")(function* applyDirectives({
  results,
  external,
  options,
  toDiagnostic,
}: {
  readonly results: readonly NativeResult[];
  readonly external: readonly Diagnostic[];
  readonly options: FinishOptions;
  readonly toDiagnostic: (path: string) => (diagnostic: NativeDiagnostic) => Diagnostic;
}) {
  const targets = pipe(
    results,
    Arr.flatMap((result) => Option.toArray(targetOf(external)(result))),
  );
  const outputs = yield* callAddon({
    addon: native,
    name: "y8",
    files: targets.length,
    call: (addon) => addon.finishDirectives(pipe(targets, Arr.map(inputOf)), options),
    failWith: failedWith,
  });
  const handled = new Set(
    pipe(
      targets,
      Arr.map(({ path }) => path),
    ),
  );
  const untouched = pipe(
    external,
    Arr.filter(({ path }) => !handled.has(path)),
  );
  const settled = pipe(targets, Arr.zip(outputs), Arr.flatMap(settledOf(toDiagnostic)));
  return [...untouched, ...settled];
});
