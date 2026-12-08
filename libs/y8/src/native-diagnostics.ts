import { present } from "@r_masseater/lint-host";
import { Array as Arr, Match, Option, pipe } from "effect";

import type { Diagnostic } from "#/config/index.ts";
import { nativeDiagnosticsIn } from "#/native/index.ts";
import type { NativeDiagnostic, NativeResult } from "#/native/index.ts";
import { BUILTIN } from "#/rule/index.ts";

type RangeFields = Partial<{ readonly column: number; readonly length: number }>;

const rangeOf = (diagnostic: NativeDiagnostic): RangeFields =>
  present(Option.fromNullishOr(diagnostic.range), ([column, length]) => ({ column, length }));

const severityOf = (diagnostic: NativeDiagnostic): Diagnostic["severity"] =>
  Match.value(diagnostic.severity).pipe(
    Match.when("warning", (): Diagnostic["severity"] => "warn"),
    Match.orElse((): Diagnostic["severity"] => "error"),
  );

/** @hime5 y8.native-diagnostics.unused-directive Name the native addon gives a finding about an inline directive that suppressed nothing. */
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
