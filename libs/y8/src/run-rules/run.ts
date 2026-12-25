import { once } from "@r_masseater/quinvaro";
import type { mergeOutcomes } from "@r_masseater/vpa";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { Array as Arr, Option, String as Str, Struct, pipe } from "effect";
import type { Effect } from "effect";

import type { MarkdownNode, Project, Report, Rule, Visitors } from "#/config/index.ts";
import type { SourceView } from "#/native/index.ts";

import { documentOf } from "./document.ts";
import type { Document } from "./document.ts";
import { writtenEdit } from "./fix.ts";
import { frontmatterOf } from "./frontmatter.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ActiveRule<Given> = Omit<
  Effect.Success<ReturnType<ReturnType<typeof defineLinter>["resolve"]>>[number],
  "rule"
> &
  Readonly<{ rule: Given }>;

/** @hime5 y8.run.first-line */
const FIRST_LINE = 1;

/** @hime5 y8.run.line-break */
const LINE_BREAK = "\n";

/**
 * @hime5 y8.run.script-input
 * @stability experimental
 */
export interface ScriptInput {
  readonly path: string;
  readonly written: string;
  readonly source: SourceView;
  readonly rules: readonly ActiveRule<Rule>[];
  readonly project: Project;
  readonly noteUndeclared: (rule: string) => void;
}

type OtherFiles = Pick<
  Parameters<Rule["create"]>[0],
  "exists" | "filesUnder" | "manifest" | "manifestOf" | "readText"
>;

/** @hime5 y8.run.handler */
type Handler = (node: MarkdownNode) => void;

const handlersIn = (visitors: readonly Visitors[]): ReadonlyMap<string, readonly Handler[]> => {
  const handlers = new Map<string, Handler[]>();
  for (const visitor of visitors) {
    for (const key of Struct.keys(visitor)) {
      const given = Option.fromNullishOr(visitor[key]);
      handlers.getOrInsertComputed(key, () => []).push(...Option.toArray(given));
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

/** @hime5 y8.run.reporting */
interface Reporting {
  readonly path: string;
  readonly document: Document;
  readonly written: () => ReturnType<typeof writtenEdit>;
}

const findingOf =
  ({ path, document, written }: Reporting, rule: ActiveRule<Rule>) =>
  (report: Report): Finding => {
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
      rule: rule.id,
      message: messageOf(report),
      column: columnOf(report, position),
      length: report.length,
      fix: pipe(
        Option.fromNullishOr(report.fix),
        Option.map((edit) => written()(edit)),
        Option.getOrUndefined,
      ),
    };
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

const runOn = (input: ScriptInput, document: Document): readonly Finding[] => {
  const found: Finding[] = [];
  const text = input.source.text();
  const reporting: Reporting = {
    path: input.path,
    document,
    written: once(() => writtenEdit(input.written, document.positionOf)),
  };
  const lines = once(() => Str.split(text, LINE_BREAK));
  const frontmatter = once(() => frontmatterOf(input.source.yaml()));
  const visitors = pipe(
    input.rules,
    Arr.map((rule) => {
      const toDiagnostic = findingOf(reporting, rule);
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
        text,
        get lines() {
          return lines();
        },
        options: rule.options,
        root: document.root,
        textOf: document.textOf,
        positionOf: document.positionOf,
        report: (report) => {
          found.push(toDiagnostic(report));
        },
      });
    }),
  );
  const handlers = handlersIn(visitors);
  document.walk((key) => handlers.get(key) ?? []);
  return found;
};

/** @stability experimental */
export const runScriptRules = (input: ScriptInput): readonly Finding[] =>
  pipe(
    documentOf(input.source),
    Option.filter(() => Arr.isReadonlyArrayNonEmpty(input.rules)),
    Option.map((document) => runOn(input, document)),
    Option.getOrElse((): readonly Finding[] => []),
  );
