import { toolFailed } from "@r_masseater/vpa";
import type { mergeOutcomes, installAll } from "@r_masseater/vpa";
import { callAddon } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { native } from "#/native/index.ts";
import type {
  ExternalFinding,
  FinishInput,
  FinishOptions,
  FinishOutput,
  NativeDiagnostic,
  ReadOutput,
} from "#/native/index.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 y8.apply.unused-rule */
const UNUSED_RULE = "y8/unused-directive";

/** @hime5 y8.apply.target */
interface Target {
  readonly path: string;
  readonly text: string;
  readonly findings: readonly Finding[];
}

/** @hime5 y8.apply.json-schema */
const JsonSchema = Schema.fromJsonString(Schema.Unknown);

const unusedIn = (text: string): readonly NativeDiagnostic[] =>
  pipe(
    Schema.decodeOption(JsonSchema)(text),
    Option.filter((value): value is readonly NativeDiagnostic[] => Arr.isArray(value)),
    Option.getOrElse((): readonly NativeDiagnostic[] => []),
  );

/** @hime5 y8.apply.first-line */
const FIRST_LINE = 1;

const findingOf = (finding: Finding): ExternalFinding => ({
  rule: finding.rule,
  line: finding.line ?? FIRST_LINE,
  ...pipe(
    Option.fromNullishOr(finding.column),
    Option.match({ onNone: () => ({}), onSome: (column) => ({ column }) }),
  ),
});

const targetOf =
  (found: readonly Finding[]) =>
  (output: ReadOutput): Option.Option<Target> =>
    pipe(
      Option.fromNullishOr(output.text),
      Option.map((text) => ({
        path: output.path,
        text,
        findings: pipe(
          found,
          Arr.filter((finding) => finding.file === output.path),
        ),
      })),
    );

const inputOf = ({ text, findings }: Target): FinishInput => ({
  text,
  findings: pipe(findings, Arr.map(findingOf)),
});

const rangeOf = (diagnostic: NativeDiagnostic): Partial<Pick<Finding, "column" | "length">> =>
  pipe(
    Option.fromNullishOr(diagnostic.range),
    Option.match({
      onNone: () => ({}),
      onSome: ([column, length]) => ({ column, length }),
    }),
  );

const unusedFinding =
  (path: string) =>
  (diagnostic: NativeDiagnostic): Finding => ({
    rule: UNUSED_RULE,
    file: path,
    line: diagnostic.line,
    ...rangeOf(diagnostic),
    message: pipe(
      Option.fromNullishOr(diagnostic.detail),
      Option.match({
        onNone: () => diagnostic.description,
        onSome: (detail) => `${diagnostic.description}: ${detail}`,
      }),
    ),
  });

const settledOf = ([target, output]: readonly [Target, FinishOutput]): readonly Finding[] => {
  const kept = pipe(
    target.findings,
    Arr.filter((_finding, index) => !(output.suppressed[index] ?? false)),
  );
  const unused = pipe(unusedIn(output.unused), Arr.map(unusedFinding(target.path)));
  return Arr.appendAll(kept, unused);
};

/** @hime5 y8.apply.directive-input */
interface DirectiveInput {
  readonly outputs: readonly ReadOutput[];
  readonly found: readonly Finding[];
  readonly options: FinishOptions;
}

/** @stability experimental */
export const applyDirectives: (
  input: DirectiveInput,
) => Effect.Effect<readonly Finding[], ToolError> = Effect.fn(function* applyDirectives({
  outputs,
  found,
  options,
}) {
  const targets = pipe(
    outputs,
    Arr.flatMap((output) => Option.toArray(targetOf(found)(output))),
  );
  const finished = yield* callAddon({
    addon: native,
    name: "y8",
    files: targets.length,
    call: (addon) => addon.finishDirectives(pipe(targets, Arr.map(inputOf)), options),
    failWith: toolFailed,
  });
  const handled = new Set(
    pipe(
      targets,
      Arr.map(({ path }) => path),
    ),
  );
  const untouched = pipe(
    found,
    Arr.filter(({ file }) => !handled.has(file)),
  );
  return [...untouched, ...pipe(targets, Arr.zip(finished), Arr.flatMap(settledOf))];
});
