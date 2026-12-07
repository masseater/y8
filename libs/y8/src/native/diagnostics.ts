import { Array as Arr, Option, Schema, pipe } from "effect";

import type { NativeDiagnostic } from "./index.ts";

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const isDiagnostics = (value: unknown): value is readonly NativeDiagnostic[] => Arr.isArray(value);

export const nativeDiagnosticsIn = (text: string): readonly NativeDiagnostic[] =>
  pipe(
    decodeJson(text),
    Option.filter(isDiagnostics),
    Option.getOrElse((): readonly NativeDiagnostic[] => []),
  );
