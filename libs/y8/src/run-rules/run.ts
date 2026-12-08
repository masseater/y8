import { present, reportedSeverity } from "@r_masseater/lint-host";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { Diagnostic, MarkdownNode, Project, Report, Visitors } from "#/config/index.ts";
import type { SourceView } from "#/native/index.ts";
import type { ScriptRule } from "#/rule/index.ts";

import { documentOf, once } from "./document.ts";
import type { Document } from "./document.ts";
import { frontmatterOf } from "./frontmatter.ts";

/** @hime5 y8.run.exit-suffix Suffix of the visitor key called after a node's children have been walked. */
const EXIT = ":exit";

/** @hime5 y8.run.first-line Line reported for a finding that carries no node or line of its own. */
const FIRST_LINE = 1;

/** @hime5 y8.run.line-break Matches any line ending so a document can be split into its lines. */
const LINE_BREAK = /\r\n|\r|\n/u;

export interface ScriptInput {
  readonly path: string;
  readonly source: SourceView;
  readonly rules: readonly ScriptRule[];
  readonly project: Project;
}

type Handler = (node: MarkdownNode) => void;

const handlerOf = (visitor: Visitors, key: keyof Visitors): Option.Option<Handler> =>
  Option.fromNullishOr(visitor[key]);

const visit = (visitors: readonly Visitors[], key: keyof Visitors, node: MarkdownNode): void => {
  for (const visitor of visitors) {
    for (const handler of Option.toArray(handlerOf(visitor, key))) {
      handler(node);
    }
  }
};

const walk = (visitors: readonly Visitors[], node: MarkdownNode): void => {
  visit(visitors, node.type, node);
  for (const child of node.children) {
    walk(visitors, child);
  }
  visit(visitors, `${node.type}${EXIT}`, node);
};

type Extras = Partial<{
  readonly column: number;
  readonly length: number;
  readonly detail: string;
}>;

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

export const runScriptRules = (input: ScriptInput): readonly Diagnostic[] =>
  pipe(
    documentOf(input.source),
    Option.filter(() => Arr.isReadonlyArrayNonEmpty(input.rules)),
    Option.map((document) => runOn(input, document)),
    Option.getOrElse((): readonly Diagnostic[] => []),
  );
