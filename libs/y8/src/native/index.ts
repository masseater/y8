import { exposes, loadAddon } from "@r_masseater/lint-host";
import type { Effect } from "effect";

import { failedWith } from "#/errors.ts";
import type { Y8Error } from "#/errors.ts";

import type { TAGS } from "./source.ts";

export { FIELD, NODE_WORDS, TAGS, sourceView } from "./source.ts";
export type { SourceView } from "./source.ts";
export { nativeDiagnosticsIn } from "./diagnostics.ts";

export type NodeType = (typeof TAGS)[number];

export type Level = "error" | "warning" | "info";

export interface NativeDiagnostic {
  readonly line: number;
  readonly ruleNames: readonly string[];
  readonly description: string;
  readonly detail: string | null;
  readonly context: string | null;
  readonly range: readonly [number, number] | null;
  readonly severity: Exclude<Level, "info">;
}

export interface PluginDiagnostic {
  readonly rule: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly detail: string | null;
  readonly severity: Exclude<Level, "info">;
}

export interface PluginOptions {
  readonly name: string;
  readonly prefix: string;
  readonly rules: Readonly<Record<string, string>>;
}

export interface NativeResult {
  readonly path: string;
  readonly diagnostics: string;
  readonly directiveUse?: string | null;
  readonly pluginDiagnostics?: readonly PluginDiagnostic[] | null;
  readonly source?: Uint8Array | null;
}

export interface NativeOptions {
  readonly config?: Readonly<Record<string, unknown>>;
  readonly inlineConfig?: boolean;
  readonly reportUnusedDirectives?: boolean;
  readonly keepTree?: boolean;
  readonly keepSource?: boolean;
  readonly traceparent?: string;
  readonly root?: string;
  readonly plugins?: readonly PluginOptions[];
  readonly cacheDir?: string;
}

export interface ExternalFinding {
  readonly rule: string;
  readonly line: number;
  readonly column?: number;
}

export interface FinishInput {
  readonly text: string;
  readonly used: string;
  readonly findings: readonly ExternalFinding[];
}

export interface FinishOptions {
  readonly inlineConfig: boolean;
  readonly reportUnusedDirectives: boolean;
}

export interface FinishOutput {
  readonly suppressed: readonly boolean[];
  readonly unused: string;
}

export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

export interface Native {
  readonly lint: (files: readonly SourceFile[], options: NativeOptions) => readonly NativeResult[];
  readonly lintPaths: (
    root: string,
    paths: readonly string[],
    options: NativeOptions,
  ) => readonly NativeResult[];
  readonly finishDirectives: (
    files: readonly FinishInput[],
    options: FinishOptions,
  ) => readonly FinishOutput[];
  readonly flushTelemetry: () => Promise<void>;
  readonly readTexts: (root: string, paths: readonly string[]) => readonly (string | null)[];
}

/** @hime5 y8.native.native-functions Functions a loaded module must export to count as the y8 addon. */
const NATIVE_FUNCTIONS = [
  "lint",
  "lintPaths",
  "finishDirectives",
  "flushTelemetry",
  "readTexts",
] as const;

const isNative = exposes<Native>(NATIVE_FUNCTIONS);

/** @hime5 y8.native.addon Loads the compiled y8 addon for this platform, failing with a y8 error when it is missing or incomplete. */
export const native: Effect.Effect<Native, Y8Error> = loadAddon({
  packageName: "@r_masseater/y8",
  binary: "y8",
  from: import.meta.url,
  isAddon: isNative,
  failWith: failedWith,
});
