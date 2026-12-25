import { toolFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { exposes, loadAddon } from "@r_masseater/vpa-lintframe/addon";
import type { Effect } from "effect";

import type { TAGS } from "./source.ts";

type ToolError = Effect.Error<typeof installAll>;

export { FIELD, NODE_WORDS, TAG, TAGS, sourceView, tag } from "./source.ts";
export type { SourceView } from "./source.ts";

export type NodeType = (typeof TAGS)[number];

/** @hime5 y8.native.source-file */
export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

/** @hime5 y8.native.read-options */
export interface ReadOptions {
  readonly tree: boolean;
  readonly comments: boolean;
  readonly traceparent?: string;
}

/** @hime5 y8.native.comment */
export interface Comment {
  readonly action: "disable" | "enable" | "disable-line" | "disable-next-line";
  readonly names: readonly string[];
  readonly line: number;
  readonly column: number;
  readonly length: number;
  readonly nextLine?: number;
}

/** @hime5 y8.native.read-output */
export interface ReadOutput {
  readonly path: string;
  readonly text?: string;
  readonly source?: Uint8Array;
  readonly comments: readonly Comment[];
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
  readonly flushTelemetry: () => Promise<void>;
  readonly readTexts: (root: string, paths: readonly string[]) => readonly (string | null)[];
}

/** @hime5 y8.native.native-functions */
const NATIVE_FUNCTIONS = ["readSources", "parseTexts", "flushTelemetry", "readTexts"] as const;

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
