import { present } from "@r_masseater/lint-host";
import { Array as Arr, Match, Option, pipe } from "effect";

import type { Diagnostic } from "#/config/index.ts";
import type { NativeResult, PluginDiagnostic } from "#/native/index.ts";

/**
 * Turns a plugin's reported level into an error or a warning, treating anything below error as a
 * warning.
 */
const severityOf = (diagnostic: PluginDiagnostic): Diagnostic["severity"] =>
  Match.value(diagnostic.severity).pipe(
    Match.when("error", (): Diagnostic["severity"] => "error"),
    Match.orElse((): Diagnostic["severity"] => "warn"),
  );

/** Converts a finding from a JavaScript plugin into a finding of the file it was reported in. */
const diagnosticOf =
  (path: string) =>
  (diagnostic: PluginDiagnostic): Diagnostic => ({
    path,
    line: diagnostic.line,
    column: diagnostic.column,
    rule: diagnostic.rule,
    message: diagnostic.message,
    severity: severityOf(diagnostic),
    ...present(Option.fromNullishOr(diagnostic.detail), (detail) => ({ detail })),
  });

/** Collects the findings that JavaScript plugins reported on one linted file. */
export const pluginDiagnosticsOf = (result: NativeResult): readonly Diagnostic[] =>
  pipe(result.pluginDiagnostics ?? [], Arr.map(diagnosticOf(result.path)));
