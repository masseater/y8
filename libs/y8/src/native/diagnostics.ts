import { Array as Arr, Option, Schema, pipe } from "effect";

import type { NativeDiagnostic } from "./index.ts";

/** Parses JSON text without failing, giving nothing when it is malformed. */
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

/** Accepts an array as the list of findings the native linter wrote. */
const isDiagnostics = (value: unknown): value is readonly NativeDiagnostic[] => Arr.isArray(value);

/** Reads the findings the native linter printed as JSON, or none when the output is not a list. */
export const nativeDiagnosticsIn = (text: string): readonly NativeDiagnostic[] =>
  pipe(
    decodeJson(text),
    Option.filter(isDiagnostics),
    Option.getOrElse((): readonly NativeDiagnostic[] => []),
  );
