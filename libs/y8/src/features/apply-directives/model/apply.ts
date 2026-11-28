import { callAddon, present } from "@masseater.dev/lint-host";
import { Array as Arr, Effect, Option, pipe } from "effect";

import type { Diagnostic } from "#/shared/config/index.ts";
import { failedWith } from "#/shared/lib/errors.ts";
import { native, nativeDiagnosticsIn, sourceView } from "#/shared/native/index.ts";
import type {
  ExternalFinding,
  FinishInput,
  FinishOptions,
  FinishOutput,
  NativeDiagnostic,
  NativeResult,
} from "#/shared/native/index.ts";

interface Target {
  readonly path: string;
  readonly text: string;
  readonly used: string;
  readonly findings: readonly Diagnostic[];
}

const findingOf = (diagnostic: Diagnostic): ExternalFinding => ({
  rule: diagnostic.rule,
  line: diagnostic.line,
  ...present(Option.fromNullishOr(diagnostic.column), (column) => ({ column })),
});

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

const inputOf = ({ text, used, findings }: Target): FinishInput => ({
  text,
  used,
  findings: pipe(findings, Arr.map(findingOf)),
});

const keptOf = (target: Target, output: FinishOutput): readonly Diagnostic[] =>
  pipe(
    target.findings,
    Arr.filter((_finding, index) => !(output.suppressed[index] ?? false)),
  );

const settledOf =
  (toDiagnostic: (path: string) => (diagnostic: NativeDiagnostic) => Diagnostic) =>
  ([target, output]: readonly [Target, FinishOutput]): readonly Diagnostic[] => {
    const unused = pipe(nativeDiagnosticsIn(output.unused), Arr.map(toDiagnostic(target.path)));
    return Arr.appendAll(keptOf(target, output), unused);
  };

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
