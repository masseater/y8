import { pathToFileURL } from "node:url";

import { Array as Arr, Effect, Option, Path, Predicate, Schema, String as Str, pipe } from "effect";

import { editBetween } from "./edit-between.ts";

/** @hime5 y8-rules.record-markdownlint.byte-order-mark */
const BYTE_ORDER_MARK = "\uFEFF";

/** @hime5 y8-rules.record-markdownlint.line-break */
const LINE_BREAK = /\r\n?/gu;

/** @hime5 y8-rules.record-markdownlint.units */
const Units = Schema.OptionFromNullOr(Schema.Finite);

/** @hime5 y8-rules.record-markdownlint.finding */
export const Finding = Schema.Tuple([Schema.String, Schema.Finite, Units, Units, Schema.String]);

/** @hime5 y8-rules.record-markdownlint.fix */
export const Fix = Schema.Tuple([
  Schema.String,
  Schema.Finite,
  Schema.Finite,
  Schema.Finite,
  Schema.String,
]);

/** @hime5 y8-rules.record-markdownlint.lint-error */
interface LintError {
  readonly lineNumber: number;
  readonly ruleNames: readonly [id: string, ...aliases: string[]];
  readonly ruleDescription: string;
  readonly errorDetail: string | null;
  readonly errorContext: string | null;
  readonly errorRange: readonly [column: number, length: number] | null;
  readonly fixInfo: object | null;
}

/** @hime5 y8-rules.record-markdownlint.library */
interface Markdownlint {
  readonly lint: (options: {
    readonly strings: { readonly document: string };
    readonly config: Readonly<Record<string, unknown>>;
    readonly noInlineConfig: boolean;
  }) => { readonly document: readonly LintError[] };
  readonly applyFixes: (text: string, errors: readonly LintError[]) => string;
}

/** @hime5 y8-rules.record-markdownlint.document */
interface Document {
  readonly content: string;
  readonly rules: Readonly<Record<string, unknown>>;
}

const normalized = (text: string): string =>
  pipe(
    Str.startsWith(BYTE_ORDER_MARK)(text),
    (isMarked) => Str.slice(Number(isMarked))(text),
    Str.replaceAll(LINE_BREAK, "\n"),
  );

const messageOf = ({ ruleDescription, errorDetail, errorContext }: LintError): string => {
  const detail = Option.map(Option.fromNullishOr(errorDetail), (text) => `[${text}]`);
  const context = Option.map(Option.fromNullishOr(errorContext), (text) => `[Context: "${text}"]`);
  return pipe([Option.some(ruleDescription), detail, context], Arr.getSomes, Arr.join(" "));
};

const errorsIn =
  ({ lint }: Markdownlint) =>
  ({ content, rules }: Document): readonly LintError[] =>
    lint({
      strings: { document: content },
      config: { default: false, ...rules },
      noInlineConfig: true,
    }).document;

const findingOf = (found: LintError): typeof Finding.Type => {
  const [rule] = found.ruleNames;
  const range = Option.fromNullishOr(found.errorRange);
  const column = pipe(
    range,
    Option.map(([at]) => at),
  );
  const length = pipe(
    range,
    Option.map(([, units]) => units),
  );
  return [rule, found.lineNumber, column, length, messageOf(found)];
};

export const findingsOf =
  (library: Markdownlint) =>
  (document: Document): readonly (typeof Finding.Type)[] =>
    pipe(errorsIn(library)(document), Arr.map(findingOf));

export const fixesOf =
  (library: Markdownlint) =>
  (document: Document): readonly (typeof Fix.Type)[] => {
    const text = normalized(document.content);
    const fixOf = (found: LintError): typeof Fix.Type => {
      const [rule] = found.ruleNames;
      const fixed = normalized(library.applyFixes(text, [found]));
      return [rule, found.lineNumber, ...editBetween(text, fixed)];
    };
    return pipe(
      errorsIn(library)({ content: text, rules: document.rules }),
      Arr.filter(({ fixInfo }) => Predicate.isNotNullish(fixInfo)),
      Arr.map(fixOf),
    );
  };

/** @hime5 y8-rules.record-markdownlint.lint-module */
const LintModule = Schema.Struct({
  lint: Schema.declare((value): value is Markdownlint["lint"] => Predicate.isFunction(value)),
});

/** @hime5 y8-rules.record-markdownlint.fix-module */
const FixModule = Schema.Struct({
  applyFixes: Schema.declare((value): value is Markdownlint["applyFixes"] =>
    Predicate.isFunction(value),
  ),
});

/** @internal */
export const importMarkdownlint = (
  checkout: string,
): Effect.Effect<Markdownlint, never, Path.Path> =>
  Effect.gen(function* importing() {
    const path = yield* Path.Path;
    const load = (file: string): Effect.Effect<unknown> => {
      const { href } = pathToFileURL(path.join(checkout, "lib", file));
      return Effect.promise((): Promise<unknown> => import(href));
    };
    const linter = yield* load("exports-sync.mjs");
    const fixer = yield* load("exports.mjs");
    const { lint } = yield* Schema.decodeUnknownEffect(LintModule)(linter);
    const { applyFixes } = yield* Schema.decodeUnknownEffect(FixModule)(fixer);
    return { lint, applyFixes };
  }).pipe(Effect.orDie);
