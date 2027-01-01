import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  Console,
  Effect,
  FileSystem,
  Path,
  Record,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { Argument, Command } from "effect/cli";

import { captureCalls } from "./capture-calls.ts";
import { Finding, Fix, findingsOf, fixesOf, importMarkdownlint } from "./markdownlint.ts";

/** @hime5 y8-rules.record-markdownlint.repository */
const REPOSITORY = "https://github.com/DavidAnson/markdownlint";

/** @hime5 y8-rules.record-markdownlint.fixtures */
const FIXTURES = `${import.meta.dirname}/../../native/core/tests/fixtures/markdownlint`;

/** @hime5 y8-rules.record-markdownlint.lint-call */
const LintCall = Schema.Struct({
  id: Schema.String,
  content: Schema.String,
  rules: Schema.Record(Schema.String, Schema.Json),
  expect: Schema.Array(Finding),
});

const encodeCall = Schema.encodeEffect(Schema.fromJsonString(LintCall));

const encodeId = Schema.encodeEffect(Schema.fromJsonString(Schema.String));

const encodeEdits = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(Fix)));

const encodeFixes = Effect.fn(function* encodeFixes({
  id,
  edits,
}: {
  readonly id: string;
  readonly edits: readonly (typeof Fix.Type)[];
}) {
  return `${yield* encodeId(id)}:${yield* encodeEdits(edits)}`;
});

const inLines = (entries: readonly string[]): string =>
  pipe(Arr.join(entries, ",\n"), Str.replaceAll("\uFEFF", String.raw`\uFEFF`));

const checkedOut = Effect.fn(function* checkedOut(version: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const checkout = yield* fileSystem.makeTempDirectoryScoped();
  yield* run("git", ["clone", "--depth", "1", "--branch", `v${version}`, REPOSITORY, checkout]);
  yield* run("npm", ["install", "--ignore-scripts"], { cwd: checkout });
  return checkout;
});

const capturedFrom = Effect.fn(function* capturedFrom(checkout: string) {
  const calls = yield* captureCalls(checkout);
  return pipe(
    Arr.groupBy(calls, ({ name }) => name),
    Record.values,
    Arr.flatMap(Arr.map((call, index) => ({ ...call, id: `${call.name}#${String(index)}` }))),
  );
});

const write = Effect.fn(function* write(file: string, text: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fileSystem.writeFileString(path.join(FIXTURES, file), text);
});

const record = Effect.fn(function* record(version: string) {
  const checkout = yield* checkedOut(version);
  const calls = yield* capturedFrom(checkout);
  const library = yield* importMarkdownlint(checkout);
  const encodedCalls = pipe(
    calls,
    Arr.map((call) => encodeCall({ ...call, expect: findingsOf(library)(call) })),
  );
  const encodedFixes = pipe(
    calls,
    Arr.map((call) => ({ id: call.id, edits: fixesOf(library)(call) })),
    Arr.filter(({ edits }) => Arr.isReadonlyArrayNonEmpty(edits)),
    Arr.map(encodeFixes),
  );
  const recorded = yield* Effect.all(encodedCalls, { concurrency: 1 });
  const fixes = yield* Effect.all(encodedFixes, { concurrency: 1 });
  yield* write("lint-calls.json", `[\n${inLines(recorded)}\n]\n`);
  yield* write("fixes.json", `{\n${inLines(fixes)}\n}\n`);
  yield* Console.log(`${String(calls.length)} calls of markdownlint ${version}`);
}, Effect.scoped);

/**
 * @hime5 y8-rules.record-markdownlint.command
 * @internal
 */
export const command: Command.Command<
  "record-markdownlint",
  { readonly version: string },
  object,
  Effect.Error<ReturnType<typeof captureCalls>>,
  Effect.Services<ReturnType<typeof captureCalls>>
> = Command.make("record-markdownlint", { version: Argument.String("version") }, ({ version }) =>
  record(version).pipe(Effect.catchTags({ PlatformError: Effect.die, SchemaError: Effect.die })),
);
