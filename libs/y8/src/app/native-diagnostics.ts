import { present } from "@masseater.dev/lint-host";
import { Array as Arr, Match, Option, pipe } from "effect";

import { BUILTIN } from "#/entities/rule/index.ts";
import type { Diagnostic } from "#/shared/config/index.ts";
import { nativeDiagnosticsIn } from "#/shared/native/index.ts";
import type { NativeDiagnostic, NativeResult } from "#/shared/native/index.ts";

type RangeFields = Partial<{ readonly column: number; readonly length: number }>;

const rangeOf = (diagnostic: NativeDiagnostic): RangeFields =>
  present(Option.fromNullishOr(diagnostic.range), ([column, length]) => ({ column, length }));

const severityOf = (diagnostic: NativeDiagnostic): Diagnostic["severity"] =>
  Match.value(diagnostic.severity).pipe(
    Match.when("warning", (): Diagnostic["severity"] => "warn"),
    Match.orElse((): Diagnostic["severity"] => "error"),
  );

const UNUSED_DIRECTIVE = "y8-unused-directive";

const ruleIdOf = (name: string): string =>
  Match.value(name).pipe(
    Match.when(UNUSED_DIRECTIVE, () => "y8/unused-directive"),
    Match.orElse((other) => `${BUILTIN}/${other}`),
  );

export const fromNative =
  (path: string) =>
  (diagnostic: NativeDiagnostic): Diagnostic => ({
    path,
    line: diagnostic.line,
    rule: Arr.head(diagnostic.ruleNames).pipe(
      Option.getOrElse(() => ""),
      ruleIdOf,
    ),
    message: diagnostic.description,
    severity: severityOf(diagnostic),
    ...rangeOf(diagnostic),
    ...present(Option.fromNullishOr(diagnostic.detail), (detail) => ({ detail })),
    ...present(Option.fromNullishOr(diagnostic.context), (context) => ({ context })),
  });

export const builtinOf = (result: NativeResult): readonly Diagnostic[] =>
  pipe(nativeDiagnosticsIn(result.diagnostics), Arr.map(fromNative(result.path)));
