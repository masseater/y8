import type { mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Match, Option, Predicate, pipe } from "effect";

import { matchesAny } from "#/markdown.ts";
import type { Comment, ReadOutput } from "#/native/index.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/** @hime5 y8.apply.unused-rule */
const UNUSED_RULE = "y8/unused-directive";

/** @hime5 y8.apply.unused-message */
const UNUSED_MESSAGE = "A y8 comment disables a rule that reports nothing in its range";

/** @hime5 y8.apply.every-rule */
const EVERY_RULE = "all rules";

/** @hime5 y8.apply.first */
const FIRST = 1;

/** @hime5 y8.apply.next */
const NEXT = 1;

/** @hime5 y8.apply.place */
interface Place {
  readonly line: number;
  readonly column: number;
}

/** @hime5 y8.apply.span */
interface Span {
  readonly start: Place;
  readonly end: Place;
}

/** @hime5 y8.apply.file-end */
const FILE_END: Place = { line: Number.POSITIVE_INFINITY, column: FIRST };

const isBefore = (left: Place, right: Place): boolean =>
  left.line < right.line || (left.line === right.line && left.column < right.column);

const overlaps = (left: Span, right: Span): boolean =>
  isBefore(left.start, right.end) && isBefore(right.start, left.end);

const lines = (first: number, last: number): Span => ({
  start: { line: first, column: FIRST },
  end: { line: last + NEXT, column: FIRST },
});

const spanOf = ({ line = FIRST, column }: Finding): Span =>
  pipe(
    Option.fromNullishOr(column),
    Option.match({
      onNone: () => lines(line, line),
      onSome: (at) => ({ start: { line, column: at }, end: { line, column: at + NEXT } }),
    }),
  );

const concerns =
  (rule: string) =>
  ({ names }: Comment): boolean =>
    Arr.isReadonlyArrayEmpty(names) || matchesAny(names)(rule);

const enables = ({ action }: Comment): boolean => action === "enable";

/** @hime5 y8.apply.disabling */
interface Disabling {
  readonly comment: Comment;
  readonly enabling: readonly Comment[];
}

const untilEnabled = ({ comment, enabling }: Disabling, rule: string): Span => ({
  start: { line: comment.line, column: comment.column + comment.length },
  end: pipe(
    enabling,
    Arr.findFirst(concerns(rule)),
    Option.getOrElse(() => FILE_END),
  ),
});

const rangeOf = (disabling: Disabling, rule: string): Option.Option<Span> =>
  Match.value(disabling.comment).pipe(
    Match.when({ action: "disable-line" }, ({ line }) => Option.some(lines(line, line))),
    Match.when({ action: "disable-next-line" }, ({ line, nextLine }) =>
      Option.map(Option.fromNullishOr(nextLine), (last) => lines(line + NEXT, last)),
    ),
    Match.orElse(() => Option.some(untilEnabled(disabling, rule))),
  );

const stops =
  (disabling: Disabling) =>
  (finding: Finding): boolean =>
    concerns(finding.rule)(disabling.comment) &&
    Option.exists(rangeOf(disabling, finding.rule), (range) => overlaps(range, spanOf(finding)));

const disablingsOf = (comments: readonly Comment[]): readonly Disabling[] =>
  pipe(
    comments,
    Arr.map((comment, index): Disabling => ({
      comment,
      enabling: pipe(comments, Arr.drop(index + NEXT), Arr.filter(enables)),
    })),
    Arr.filter(({ comment }) => !enables(comment)),
  );

const unusedNames = ({ names }: Comment, stopped: readonly Finding[]): readonly string[] =>
  Arr.match(names, {
    onEmpty: () =>
      pipe(
        [EVERY_RULE],
        Arr.filter(() => Arr.isReadonlyArrayEmpty(stopped)),
      ),
    onNonEmpty: Arr.filter(
      (name) =>
        !pipe(
          stopped,
          Arr.some(({ rule }) => matchesAny([name])(rule)),
        ),
    ),
  });

const unusedIn =
  (file: string, findings: readonly Finding[]) =>
  (disabling: Disabling): readonly Finding[] => {
    const { line, column, length } = disabling.comment;
    const stopped = pipe(findings, Arr.filter(stops(disabling)));
    return pipe(
      unusedNames(disabling.comment, stopped),
      Arr.map((name) => ({
        rule: UNUSED_RULE,
        file,
        line,
        column,
        length,
        message: `${UNUSED_MESSAGE}: ${name} reports nothing in the range of this comment`,
      })),
    );
  };

/** @hime5 y8.apply.directive-input */
interface DirectiveInput {
  readonly outputs: readonly Pick<ReadOutput, "path" | "comments">[];
  readonly found: readonly Finding[];
  readonly reportsUnused: boolean;
}

/** @stability experimental */
export const applyDirectives = ({
  outputs,
  found,
  reportsUnused,
}: DirectiveInput): readonly Finding[] => {
  const byFile = Map.groupBy(found, ({ file }) => file);
  const disabledIn = new Map(
    pipe(
      outputs,
      Arr.map(({ path, comments }) => [path, disablingsOf(comments)]),
    ),
  );
  const files = Arr.dedupe([...byFile.keys(), ...disabledIn.keys()]);
  return pipe(
    files,
    Arr.flatMap((file) => {
      const findings = byFile.get(file) ?? [];
      const disablings = disabledIn.get(file) ?? [];
      const isStopped = Predicate.some(pipe(disablings, Arr.map(stops)));
      const unused = pipe(
        disablings,
        Arr.filter(() => reportsUnused),
        Arr.flatMap(unusedIn(file, findings)),
      );
      return pipe(findings, Arr.filter(Predicate.not(isStopped)), Arr.appendAll(unused));
    }),
  );
};
