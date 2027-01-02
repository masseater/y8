import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Effect, Equal, FileSystem, Path, Schema, String as Str, pipe } from "effect";

/** @hime5 y8-rules.record-markdownlint.capture */
const CAPTURE = String.raw`
import { appendFileSync } from "node:fs";
function lintContent(ruleList, aliases, name, content, parser, config, configParsers, frontMatter, catches, noInlineConfig, ...rest) {
  if (process.env.LINT_CALLS && ruleList.length === rules.length) {
    const configured = content.replaceAll(/(?<=<!--\s*)markdownlint-(?!configure-file)/gi, "");
    const { effectiveConfig, enabledRuleList } = getEnabledRulesPerLineNumber(ruleList, [configured], noInlineConfig, config, configParsers, aliases);
    const options = Object.fromEntries(enabledRuleList.map(({ names: [id] }) => [id, effectiveConfig[id]]));
    appendFileSync(process.env.LINT_CALLS, JSON.stringify({ name, content, rules: options }) + "\n");
  }
  return lintUncaptured(ruleList, aliases, name, content, parser, config, configParsers, frontMatter, catches, noInlineConfig, ...rest);
}
`;

/** @hime5 y8-rules.record-markdownlint.captured-call */
const CapturedCall = Schema.Struct({
  name: Schema.String,
  content: Schema.String,
  rules: Schema.Record(Schema.String, Schema.Json),
});

const decodeCalls = pipe(
  CapturedCall,
  Schema.fromJsonString,
  Schema.Array,
  Schema.decodeUnknownEffect,
);

const decodeScript = Schema.decodeEffect(Schema.fromJsonString(Schema.String));

const addCapture = Effect.fn(function* addCapture(checkout: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const linter = path.join(checkout, "lib", "markdownlint.mjs");
  const source = yield* fileSystem.readFileString(linter);
  const renamed = Str.replace("function lintContent(", "function lintUncaptured(")(source);
  yield* fileSystem.writeFileString(linter, `${renamed}${CAPTURE}`);
});

const isModule = (word: string): boolean =>
  pipe(
    SCRIPT_EXTENSIONS,
    Arr.some((extension) => Str.endsWith(extension)(word)),
  );

const testModules = Effect.fn(function* testModules(checkout: string) {
  const printed = yield* run("npm", ["pkg", "get", "scripts.test"], { cwd: checkout });
  const script = yield* decodeScript(printed);
  return pipe(Str.split(script, " "), Arr.filter(isModule));
});

type Capture = Effect.Effect<
  readonly (typeof CapturedCall.Type)[],
  Effect.Error<ReturnType<typeof run>>,
  Effect.Services<ReturnType<typeof run>> | FileSystem.FileSystem | Path.Path
>;

/** @internal */
export const captureCalls: (checkout: string) => Capture = Effect.fn(
  function* captureCalls(checkout) {
    const fileSystem = yield* FileSystem.FileSystem;
    const log = yield* fileSystem.makeTempFileScoped();
    yield* addCapture(checkout);
    const modules = yield* testModules(checkout);
    const lintWith = (module: string): ReturnType<typeof run> =>
      run("node", [module], { cwd: checkout, env: { LINT_CALLS: log } });
    yield* Effect.all(pipe(modules, Arr.map(lintWith)), { concurrency: 1 });
    const logged = yield* fileSystem.readFileString(log);
    const lines = pipe(Str.split(logged, "\n"), Arr.filter(Str.isNonEmpty));
    const calls = yield* decodeCalls(pipe(lines, Arr.sortBy(Str.Order)));
    return pipe(
      calls,
      Arr.dedupeWith(
        (one, other) => one.content === other.content && Equal.equals(one.rules, other.rules),
      ),
    );
  },
  Effect.scoped,
  Effect.catchTags({ PlatformError: Effect.die, SchemaError: Effect.die }),
);
