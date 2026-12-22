import { toolFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { exposes, loadAddon } from "@r_masseater/vpa-lintframe/addon";
import type { Effect } from "effect";

import type { TAGS } from "./source.ts";

type ToolError = Effect.Error<typeof installAll>;

export { FIELD, NODE_WORDS, TAG, TAGS, sourceView, tag } from "./source.ts";
export type { SourceView } from "./source.ts";

export type NodeType = (typeof TAGS)[number];

/** @hime5 y8.native.native-diagnostic */
export interface NativeDiagnostic {
  readonly line: number;
  readonly ruleNames: readonly string[];
  readonly description: string;
  readonly detail: string | null;
  readonly context: string | null;
  readonly range: readonly [number, number] | null;
}

/** @hime5 y8.native.source-file */
export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

/** @hime5 y8.native.read-options */
export interface ReadOptions {
  readonly keepTree?: boolean;
  readonly traceparent?: string;
}

/** @hime5 y8.native.read-output */
export interface ReadOutput {
  readonly path: string;
  readonly text: string | null;
  readonly notUtf8: boolean;
  readonly source: Uint8Array | null;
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

/** @hime5 y8.native.native */
export interface Native {
  readonly readSources: (
    root: string,
    paths: readonly string[],
    options: ReadOptions,
  ) => readonly ReadOutput[];
  readonly parseTexts: (
    files: readonly SourceFile[],
    options: ReadOptions,
  ) => readonly ReadOutput[];
  readonly finishDirectives: (
    files: readonly FinishInput[],
    options: FinishOptions,
  ) => readonly FinishOutput[];
  readonly flushTelemetry: () => Promise<void>;
  readonly readTexts: (root: string, paths: readonly string[]) => readonly (string | null)[];
}

/** @hime5 y8.native.native-functions */
const NATIVE_FUNCTIONS = [
  "readSources",
  "parseTexts",
  "finishDirectives",
  "flushTelemetry",
  "readTexts",
] as const;

const isNative = exposes<Native>(NATIVE_FUNCTIONS);

/**
 * @hime5 y8.native.addon
 * @stability experimental
 */
export const native: Effect.Effect<Native, ToolError> = loadAddon({
  packageName: "@r_masseater/y8",
  binary: "y8",
  from: import.meta.url,
  isAddon: isNative,
  failWith: toolFailed,
});
