import { exposes, loadAddon } from "@masseater.dev/lint-host";
import type { Effect } from "effect";

import { failedWith } from "#/shared/lib/errors.ts";
import type { Y8Error } from "#/shared/lib/errors.ts";

export { FIELD, NODE_WORDS, TAGS, sourceView } from "./source.ts";
export type { SourceView } from "./source.ts";
export { nativeDiagnosticsIn } from "./diagnostics.ts";

export type NodeType =
  | "document"
  | "paragraph"
  | "heading"
  | "blockQuote"
  | "codeBlock"
  | "htmlBlock"
  | "list"
  | "listItem"
  | "footnoteDefinition"
  | "table"
  | "tableHead"
  | "tableRow"
  | "tableCell"
  | "emphasis"
  | "strong"
  | "strikethrough"
  | "link"
  | "image"
  | "text"
  | "code"
  | "html"
  | "inlineHtml"
  | "softBreak"
  | "hardBreak"
  | "thematicBreak"
  | "math"
  | "mathBlock"
  | "footnoteReference"
  | "taskListMarker"
  | "other";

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

export interface Morpheme {
  readonly word_id: number;
  readonly word_type: "KNOWN" | "UNKNOWN";
  readonly surface_form: string;
  readonly pos: string;
  readonly pos_detail_1: string;
  readonly pos_detail_2: string;
  readonly pos_detail_3: string;
  readonly conjugated_type: string;
  readonly conjugated_form: string;
  readonly basic_form: string;
  readonly reading?: string;
  readonly pronunciation?: string;
  readonly word_position: number;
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
  readonly tokenize: (text: string) => string;
}

const NATIVE_FUNCTIONS = [
  "lint",
  "lintPaths",
  "finishDirectives",
  "flushTelemetry",
  "readTexts",
  "tokenize",
] as const;

const isNative = exposes<Native>(NATIVE_FUNCTIONS);

export const native: Effect.Effect<Native, Y8Error> = loadAddon({
  packageName: "@r_masseater/y8",
  binary: "y8",
  from: import.meta.url,
  isAddon: isNative,
  failWith: failedWith,
});
