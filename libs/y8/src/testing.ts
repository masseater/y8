import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { Effect, FileSystem, Match, Path, Record as Rec } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { checkRepository } from "./linter.ts";
import type { y8 } from "./linter.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

/** @hime5 y8.testing.encoder */
const ENCODER = new TextEncoder();

const bytesOf = (content: string | Uint8Array): Uint8Array =>
  Match.value(content).pipe(
    Match.when(Match.string, (text) => ENCODER.encode(text)),
    Match.orElse((bytes) => bytes),
  );

/** @hime5 y8.testing.repository-services */
type RepositoryServices =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | ToolServices;

/** @hime5 y8.testing.files */
type Files = Readonly<Record<string, string | Uint8Array>>;

/** @hime5 y8.testing.repository */
interface TestRepository {
  readonly root: string;
  readonly write: (files: Files) => Effect.Effect<void, ToolError, RepositoryServices>;
  readonly lint: (
    settings: Y8Settings,
    argumentsOf?: readonly string[],
  ) => Effect.Effect<readonly Finding[], ToolError, RepositoryServices>;
}

const writeIn =
  (root: string): TestRepository["write"] =>
  (files) =>
    Effect.gen(function* writeFiles() {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      for (const [name, content] of Rec.toEntries(files)) {
        yield* fileSystem.makeDirectory(path.dirname(path.join(root, name)), { recursive: true });
        yield* fileSystem.writeFile(path.join(root, name), bytesOf(content));
      }
    });

const lintIn =
  (root: string): TestRepository["lint"] =>
  (settings, argumentsOf = []) =>
    checkRepository({
      key: "y8",
      root,
      configFiles: [],
      settings,
      arguments: argumentsOf,
    }).pipe(Effect.map(({ findings }) => findings));

/** @stability experimental */
export const testRepository = (
  files: Files,
): Effect.Effect<TestRepository, ToolError, RepositoryServices | Scope.Scope> =>
  Effect.gen(function* temporaryRepository() {
    const fileSystem = yield* FileSystem.FileSystem;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fileSystem.makeTempDirectoryScoped();
    const write = writeIn(root);
    yield* write(files);
    yield* spawner.exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }));
    return { root, write, lint: lintIn(root) };
  });

/** @stability experimental */
export const lintFiles = (
  files: Files,
  settings: Y8Settings,
  argumentsOf: readonly string[] = [],
): Effect.Effect<readonly Finding[], ToolError, RepositoryServices> =>
  testRepository(files).pipe(
    Effect.flatMap(({ lint }) => lint(settings, argumentsOf)),
    Effect.scoped,
  );
