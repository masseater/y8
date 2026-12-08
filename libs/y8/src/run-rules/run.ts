import { present, reportedSeverity } from "@r_masseater/lint-host";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { Diagnostic, MarkdownNode, Project, Report, Visitors } from "#/config/index.ts";
import type { SourceView } from "#/native/index.ts";
import type { ScriptRule } from "#/rule/index.ts";

import { documentOf, once } from "./document.ts";
import type { Document } from "./document.ts";
import { frontmatterOf } from "./frontmatter.ts";

/**
 * Suffix of the visitor key called after a node's children have been walked.
 * @hime5 y8.run.exit-suffix
 */
const EXIT = ":exit";

/**
 * Line reported for a finding that carries no node or line of its own.
 * @hime5 y8.run.first-line
 */
const FIRST_LINE = 1;

/**
 * Matches any line ending so a document can be split into its lines.
 * @hime5 y8.run.line-break
 */
const LINE_BREAK = /\r\n|\r|\n/u;

/** One document and the TypeScript rules to run on it within a project. */
export interface ScriptInput {
  readonly path: string;
  readonly source: SourceView;
  readonly rules: readonly ScriptRule[];
  readonly project: Project;
}

/** Visitor callback invoked on a Markdown node. */
type Handler = (node: MarkdownNode) => void;

/** Looks up the callback a visitor registered for a node type, if any. */
const handlerOf = (visitor: Visitors, key: keyof Visitors): Option.Option<Handler> =>
  Option.fromNullishOr(visitor[key]);

/** Calls every visitor's callback for one node type on a node. */
const visit = (visitors: readonly Visitors[], key: keyof Visitors, node: MarkdownNode): void => {
  for (const visitor of visitors) {
    for (const handler of Option.toArray(handlerOf(visitor, key))) {
      handler(node);
    }
  }
};

/** Traverses a Markdown tree depth first, calling enter and exit visitors on each node. */
const walk = (visitors: readonly Visitors[], node: MarkdownNode): void => {
  visit(visitors, node.type, node);
  for (const child of node.children) {
    walk(visitors, child);
  }
  visit(visitors, `${node.type}${EXIT}`, node);
};

/** Optional column, length and detail a finding may add to its line. */
type Extras = Partial<{
  readonly column: number;
  readonly length: number;
  readonly detail: string;
}>;

/**
 * Collects the column, length and detail of a report, taking the column from its node when not
 * given.
 */
const extras = (report: Report, position: Option.Option<{ readonly column: number }>): Extras => ({
  ...present(
    pipe(
      Option.fromNullishOr(report.column),
      Option.orElse(() =>
        pipe(
          position,
          Option.map(({ column }) => column),
        ),
      ),
    ),
    (column) => ({ column }),
  ),
  ...present(Option.fromNullishOr(report.length), (length) => ({ length })),
  ...present(Option.fromNullishOr(report.detail), (detail) => ({ detail })),
});

/** Turns a rule's report into a finding with the file, line and rule id. */
const diagnosticOf =
  (path: string, document: Document, rule: ScriptRule) =>
  (report: Report): Diagnostic => {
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
      path,
      line,
      rule: rule.id,
      message: report.message,
      severity: reportedSeverity(rule.setting),
      ...extras(report, position),
    };
  };

/** Runs the script rules over a parsed document and gathers their findings. */
const runOn = (input: ScriptInput, document: Document): readonly Diagnostic[] => {
  const found: Diagnostic[] = [];
  const text = input.source.text();
  const lines = once(() => Str.split(text, LINE_BREAK));
  const frontmatter = once(() => frontmatterOf(text));
  const visitors = pipe(
    input.rules,
    Arr.map((rule) => {
      const toDiagnostic = diagnosticOf(input.path, document, rule);
      return rule.rule.create({
        filename: input.path,
        get frontmatter() {
          return frontmatter();
        },
        exists: input.project.exists,
        filesUnder: input.project.under,
        manifest: input.project.manifestOf(input.path),
        manifestOf: input.project.manifestOf,
        readText: input.project.readText,
        text,
        get lines() {
          return lines();
        },
        options: rule.setting.options,
        root: document.root,
        textOf: document.textOf,
        positionOf: document.positionOf,
        report: (report) => {
          found.push(toDiagnostic(report));
        },
      });
    }),
  );
  walk(visitors, document.root);
  return found;
};

/**
 * Runs the TypeScript-defined rules on a document, giving no findings when it cannot be parsed or
 * has no such rules.
 */
export const runScriptRules = (input: ScriptInput): readonly Diagnostic[] =>
  pipe(
    documentOf(input.source),
    Option.filter(() => Arr.isReadonlyArrayNonEmpty(input.rules)),
    Option.map((document) => runOn(input, document)),
    Option.getOrElse((): readonly Diagnostic[] => []),
  );
