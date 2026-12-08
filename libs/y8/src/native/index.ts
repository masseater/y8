import { exposes, loadAddon } from "@r_masseater/lint-host";
import type { Effect } from "effect";

import { failedWith } from "#/errors.ts";
import type { Y8Error } from "#/errors.ts";

import type { TAGS } from "./source.ts";

export { FIELD, NODE_WORDS, TAGS, sourceView } from "./source.ts";
export type { SourceView } from "./source.ts";
export { nativeDiagnosticsIn } from "./diagnostics.ts";

/** Kinds of Markdown nodes the native parser produces. */
export type NodeType = (typeof TAGS)[number];

/** Severity the native linter assigns to a finding. */
export type Level = "error" | "warning" | "info";

/** A finding of a built-in markdownlint rule, as the native addon reports it. */
export interface NativeDiagnostic {
  readonly line: number;
  readonly ruleNames: readonly string[];
  readonly description: string;
  readonly detail: string | null;
  readonly context: string | null;
  readonly range: readonly [number, number] | null;
  readonly severity: Exclude<Level, "info">;
}

/** A finding of a native plugin rule, as the native addon reports it. */
export interface PluginDiagnostic {
  readonly rule: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly detail: string | null;
  readonly severity: Exclude<Level, "info">;
}

/** Settings of a native plugin: its name, rule prefix and rules. */
export interface PluginOptions {
  readonly name: string;
  readonly prefix: string;
  readonly rules: Readonly<Record<string, string>>;
}

/**
 * Output of the native addon for one file: findings, directive use, and optionally the source and
 * tree.
 */
export interface NativeResult {
  readonly path: string;
  readonly diagnostics: string;
  readonly directiveUse?: string | null;
  readonly pluginDiagnostics?: readonly PluginDiagnostic[] | null;
  readonly source?: Uint8Array | null;
}

/**
 * Settings passed to the native linter, such as the rule config and whether to keep the tree and
 * source.
 */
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

/**
 * A finding from a rule outside the native addon, handed back so inline directives can suppress it.
 */
export interface ExternalFinding {
  readonly rule: string;
  readonly line: number;
  readonly column?: number;
}

/**
 * One file's text, directive use and outside findings, given to the native addon to apply
 * directives.
 */
export interface FinishInput {
  readonly text: string;
  readonly used: string;
  readonly findings: readonly ExternalFinding[];
}

/** Whether inline directives apply and whether unused ones are reported when finishing. */
export interface FinishOptions {
  readonly inlineConfig: boolean;
  readonly reportUnusedDirectives: boolean;
}

/** Which outside findings a file's directives suppressed, and its unused directives. */
export interface FinishOutput {
  readonly suppressed: readonly boolean[];
  readonly unused: string;
}

/** A file path with its text, given to the native linter in memory. */
export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

/** Functions the compiled Rust addon exposes to the TypeScript side. */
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

/**
 * Functions a loaded module must export to count as the y8 addon.
 * @hime5 y8.native.native-functions
 */
const NATIVE_FUNCTIONS = [
  "lint",
  "lintPaths",
  "finishDirectives",
  "flushTelemetry",
  "readTexts",
] as const;

/** Guards that a loaded module exports every function of the y8 addon. */
const isNative = exposes<Native>(NATIVE_FUNCTIONS);

/**
 * Loads the compiled y8 addon for this platform, failing with a y8 error when it is missing or
 * incomplete.
 * @hime5 y8.native.addon
 */
export const native: Effect.Effect<Native, Y8Error> = loadAddon({
  packageName: "@r_masseater/y8",
  binary: "y8",
  from: import.meta.url,
  isAddon: isNative,
  failWith: failedWith,
});
