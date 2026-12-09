import { exposes, loadAddon } from "@r_masseater/lint-host";
import type { Effect } from "effect";

import { failedWith } from "#/errors.ts";
import type { Y8Error } from "#/errors.ts";

import type { TAGS } from "./source.ts";

export { FIELD, NODE_WORDS, TAG, TAGS, sourceView } from "./source.ts";
export type { SourceView } from "./source.ts";
export { nativeDiagnosticsIn } from "./diagnostics.ts";

export type NodeType = (typeof TAGS)[number];

/** @hime5 y8.native.level */
export type Level = "error" | "warning" | "info";

/** @hime5 y8.native.native-diagnostic */
export interface NativeDiagnostic {
  readonly line: number;
  readonly ruleNames: readonly string[];
  readonly description: string;
  readonly detail: string | null;
  readonly context: string | null;
  readonly range: readonly [number, number] | null;
  readonly severity: Exclude<Level, "info">;
}

/** @hime5 y8.native.plugin-diagnostic */
export interface PluginDiagnostic {
  readonly rule: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly detail: string | null;
  readonly severity: Exclude<Level, "info">;
}

/** @hime5 y8.native.plugin-options */
export interface PluginOptions {
  readonly name: string;
  readonly prefix: string;
  readonly rules: Readonly<Record<string, string>>;
}

/** @hime5 y8.native.native-result */
export interface NativeResult {
  readonly path: string;
  readonly diagnostics: string;
  readonly directiveUse?: string | null;
  readonly pluginDiagnostics?: readonly PluginDiagnostic[] | null;
  readonly source?: Uint8Array | null;
}

/** @hime5 y8.native.native-options */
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

/** @hime5 y8.native.external-finding */
export interface ExternalFinding {
  readonly rule: string;
  readonly line: number;
  readonly column?: number;
}

/** @hime5 y8.native.finish-input */
export interface FinishInput {
  readonly text: string;
  readonly used: string;
  readonly findings: readonly ExternalFinding[];
}

/** @hime5 y8.native.finish-options */
export interface FinishOptions {
  readonly inlineConfig: boolean;
  readonly reportUnusedDirectives: boolean;
}

/** @hime5 y8.native.finish-output */
export interface FinishOutput {
  readonly suppressed: readonly boolean[];
  readonly unused: string;
}

/** @hime5 y8.native.source-file */
export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

/** @hime5 y8.native.native */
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

/** @hime5 y8.native.native-functions */
const NATIVE_FUNCTIONS = [
  "lint",
  "lintPaths",
  "finishDirectives",
  "flushTelemetry",
  "readTexts",
] as const;

const isNative = exposes<Native>(NATIVE_FUNCTIONS);

/** @hime5 y8.native.addon */
export const native: Effect.Effect<Native, Y8Error> = loadAddon({
  packageName: "@r_masseater/y8",
  binary: "y8",
  from: import.meta.url,
  isAddon: isNative,
  failWith: failedWith,
});
