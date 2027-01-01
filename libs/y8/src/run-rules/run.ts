import { once } from "@r_masseater/quinvaro";
import type { mergeOutcomes } from "@r_masseater/vpa";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { Array as Arr, Option, String as Str, Struct, pipe } from "effect";
import type { Effect } from "effect";

import type { Document, Fix, Handler, MarkdownNode, VisitKey } from "#/native/index.ts";
import type { Project } from "#/read-project/index.ts";

import { frontmatterOf } from "./frontmatter.ts";
import type { Report, Rule, RuleContext, VisitedBy, Visitors } from "./rule.ts";

/** @stability experimental */
export type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/** @stability experimental */
export type ActiveRule<Given> = Omit<
  Effect.Success<ReturnType<ReturnType<typeof defineLinter>["resolve"]>>[number],
  "rule"
> &
  Readonly<{ rule: Given }>;

/** @hime5 y8.run.exit */
const EXIT = ":exit";

/** @hime5 y8.run.first-line */
const FIRST_LINE = 1;

/**
 * @hime5 y8.run.script-input
 * @stability experimental
 */
export interface ScriptInput {
  readonly path: string;
  readonly placeFixes: (fixes: readonly Fix[]) => readonly Fix[];
  readonly document: Document;
  readonly rules: readonly ActiveRule<Rule>[];
  readonly project: Project;
  readonly noteUndeclared: (rule: string) => void;
}

type OtherFiles = Pick<
  RuleContext,
  "exists" | "filesUnder" | "manifest" | "manifestOf" | "readText"
>;

const isVisitedBy = <Key extends VisitKey>(
  key: Key,
): ((node: MarkdownNode) => node is MarkdownNode & VisitedBy<Key>) => {
  const type = Str.replace(EXIT, "")(key);
  return (node): node is MarkdownNode & VisitedBy<Key> => node.type === type;
};

const handlerOf = <Key extends VisitKey>(key: Key, given: Visitors[Key]): Option.Option<Handler> =>
  pipe(
    Option.fromNullishOr(given),
    Option.map((visit): Handler => {
      const isVisited = isVisitedBy(key);
      return (node) => {
        if (isVisited(node)) {
          visit(node);
        }
      };
    }),
  );

const handlersIn = (given: readonly Visitors[]): ReadonlyMap<VisitKey, readonly Handler[]> => {
  const handlers = new Map<VisitKey, Handler[]>();
  for (const visitors of given) {
    for (const key of Struct.keys(visitors)) {
      handlers
        .getOrInsertComputed(key, () => [])
        .push(...Option.toArray(handlerOf(key, visitors[key])));
    }
  }
  return handlers;
};

const columnOf = (
  report: Report,
  position: Option.Option<{ readonly column: number }>,
): number | undefined =>
  pipe(
    Option.fromNullishOr(report.column),
    Option.orElse(() =>
      pipe(
        position,
        Option.map(({ column }) => column),
      ),
    ),
    Option.getOrUndefined,
  );

const messageOf = (report: Report): string =>
  pipe(
    Option.fromNullishOr(report.detail),
    Option.match({
      onNone: () => report.message,
      onSome: (detail) => `${report.message} [${detail}]`,
    }),
  );

/** @hime5 y8.run.reported */
interface Reported {
  readonly rule: string;
  readonly report: Report;
}

const placedFixes = (
  reported: readonly Reported[],
  placeFixes: ScriptInput["placeFixes"],
): ReadonlyMap<Fix | undefined, Fix> =>
  pipe(
    reported,
    Arr.flatMap(({ report }) => Option.toArray(Option.fromNullishOr(report.fix))),
    Arr.match({
      onEmpty: () => new Map(),
      onNonEmpty: (fixes) => new Map(Arr.zip(fixes, placeFixes(fixes))),
    }),
  );

const findingsOf = (
  { path, document, placeFixes }: ScriptInput,
  reported: readonly Reported[],
): readonly Finding[] => {
  const placed = placedFixes(reported, placeFixes);
  return pipe(
    reported,
    Arr.map(({ rule, report }): Finding => {
      const position = pipe(
        Option.fromNullishOr(report.node),
        Option.map((node) => document.positionOf(node.start)),
      );
      const line = pipe(
        Option.fromNullishOr(report.line),
        Option.orElse(() =>
          pipe(
            position,
            Option.map(({ line: at }) => at),
          ),
        ),
        Option.getOrElse(() => FIRST_LINE),
      );
      return {
        file: path,
        line,
        rule,
        message: messageOf(report),
        column: columnOf(report, position),
        length: report.length,
        fix: placed.get(report.fix),
      };
    }),
  );
};

const otherFilesOf = (
  { path, project, noteUndeclared }: ScriptInput,
  { id, rule }: ActiveRule<Rule>,
): OtherFiles => {
  const declared: OtherFiles = {
    exists: project.exists,
    filesUnder: project.under,
    get manifest(): OtherFiles["manifest"] {
      return project.manifestOf(path);
    },
    manifestOf: project.manifestOf,
    readText: project.readText,
  };
  if (rule.meta.readsOtherFiles === true) {
    return declared;
  }
  const noted =
    <Given extends readonly unknown[], Value>(read: (...given: Given) => Value) =>
    (...given: Given): Value => {
      noteUndeclared(id);
      return read(...given);
    };
  return {
    exists: noted(declared.exists),
    filesUnder: noted(declared.filesUnder),
    get manifest(): OtherFiles["manifest"] {
      return noted(() => declared.manifest)();
    },
    manifestOf: noted(declared.manifestOf),
    readText: noted(declared.readText),
  };
};

/** @stability experimental */
export const runScriptRules = (input: ScriptInput): readonly Finding[] => {
  const reported: Reported[] = [];
  const { document } = input;
  const frontmatter = once(() => frontmatterOf(document.yaml));
  const visitors = pipe(
    input.rules,
    Arr.map((rule) => {
      const others = otherFilesOf(input, rule);
      return rule.rule.create({
        filename: input.path,
        get frontmatter() {
          return frontmatter();
        },
        exists: others.exists,
        filesUnder: others.filesUnder,
        get manifest() {
          return others.manifest;
        },
        manifestOf: others.manifestOf,
        readText: others.readText,
        text: document.text,
        get lines() {
          return document.lines;
        },
        options: rule.options,
        root: document.root,
        textOf: document.textOf,
        positionOf: document.positionOf,
        report: (report) => {
          reported.push({ rule: rule.id, report });
        },
      });
    }),
  );
  const handlers = handlersIn(visitors);
  document.walk((key) => handlers.get(key) ?? []);
  return findingsOf(input, reported);
};
