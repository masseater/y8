import { toolFailed } from "@r_masseater/vpa";
import type { defineTool, installAll } from "@r_masseater/vpa";
import { exposes, loadAddon } from "@r_masseater/vpa-lintframe/addon";
import type { Effect } from "effect";

/** @stability experimental */
export type ToolError = Effect.Error<typeof installAll>;

/** @stability experimental */
export type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 y8.native.source-file */
export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

/** @hime5 y8.native.read-options */
export interface ReadOptions {
  readonly tree: boolean;
}

/** @hime5 y8.native.read-output */
export interface ReadOutput {
  readonly path: string;
  readonly text?: string;
  readonly source?: Uint8Array;
}

/** @hime5 y8.native.fix */
export interface Fix {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** @hime5 y8.native.written-fixes */
export interface WrittenFixes {
  readonly written: string;
  readonly fixes: readonly Fix[];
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
  readonly startSpans: () => void;
  readonly takeSpans: () => string;
  readonly readText: (root: string, path: string) => string | null;
  readonly placeFixes: (given: WrittenFixes) => readonly Fix[];
}

/** @hime5 y8.native.native-functions */
const NATIVE_FUNCTIONS = [
  "readSources",
  "parseTexts",
  "readText",
  "placeFixes",
  "startSpans",
  "takeSpans",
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
