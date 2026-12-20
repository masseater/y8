import type { Finding, ToolError, ToolServices } from "@r_masseater/vpa";
import { linter } from "@r_masseater/y8";
import type { Y8Settings } from "@r_masseater/y8";
import { Effect, FileSystem, Match, Path, Record as Rec } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/**
 * @hime5 y8-rules.check-repository.needs
 * @stability experimental
 */
export type Needs =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | ToolServices;

/** @hime5 y8-rules.check-repository.encoder */
const ENCODER = new TextEncoder();

const bytesOf = (content: string | Uint8Array): Uint8Array =>
  Match.value(content).pipe(
    Match.when(Match.string, (text) => ENCODER.encode(text)),
    Match.orElse((bytes) => bytes),
  );

/** @stability experimental */
export const checkRepository = (
  files: Readonly<Record<string, string | Uint8Array>>,
  settings: Y8Settings,
  argumentsOf: readonly string[] = [],
): Effect.Effect<readonly Finding[], ToolError, Needs> =>
  Effect.gen(function* fixture() {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fileSystem.makeTempDirectoryScoped();
    for (const [name, content] of Rec.toEntries(files)) {
      yield* fileSystem.makeDirectory(path.dirname(path.join(root, name)), { recursive: true });
      yield* fileSystem.writeFile(path.join(root, name), bytesOf(content));
    }
    yield* spawner.exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }));
    const outcome = yield* linter.check({
      key: "y8",
      root,
      configFiles: [],
      settings,
      arguments: argumentsOf,
    });
    return outcome.findings;
  }).pipe(Effect.scoped);
