import type { RuleEntry, RuleOptions, Severity } from "@r_masseater/lint-host";

import type { NodeType } from "#/native/index.ts";

export type { RuleEntry, RuleOptions, Severity } from "@r_masseater/lint-host";

/** Line and column of a place in a Markdown file. */
export interface Position {
  readonly line: number;
  readonly column: number;
}

/**
 * Node of the parsed Markdown tree as script rules see it, with its offsets, parent, children and
 * node data.
 */
export interface MarkdownNode {
  readonly type: NodeType;
  readonly id: number;
  readonly start: number;
  readonly end: number;
  readonly parent: MarkdownNode | undefined;
  readonly children: readonly MarkdownNode[];
  readonly data: Readonly<Record<string, unknown>>;
}

/** What a rule reports: a message placed on a node or at a line and column. */
export interface Report {
  readonly message: string;
  readonly node?: MarkdownNode;
  readonly line?: number;
  readonly column?: number;
  readonly length?: number;
  readonly detail?: string;
}

/** Parsed YAML block at the top of a Markdown file. */
export type Frontmatter = Readonly<Record<string, unknown>>;

/** package.json found for a file, with the directory it sits in. */
export interface PackageManifest {
  readonly directory: string;
  readonly data: Readonly<Record<string, unknown>>;
}

/**
 * Read access to repository files beyond the one being linted, so rules can check links and
 * manifests.
 */
export interface Project {
  readonly readText: (path: string) => string | undefined;
  readonly exists: (path: string) => boolean;
  readonly under: (directory: string) => readonly string[];
  readonly manifestOf: (file: string) => PackageManifest | undefined;
}

/**
 * Everything a rule gets while checking one file: its text, tree, frontmatter, options, project
 * access and a way to report.
 */
export interface RuleContext {
  readonly filename: string;
  readonly frontmatter: Frontmatter | undefined;
  readonly exists: (path: string) => boolean;
  readonly filesUnder: (directory: string) => readonly string[];
  readonly manifest: PackageManifest | undefined;
  readonly manifestOf: (file: string) => PackageManifest | undefined;
  readonly readText: (path: string) => string | undefined;
  readonly text: string;
  readonly lines: readonly string[];
  readonly options: RuleOptions;
  readonly root: MarkdownNode;
  readonly textOf: (node: MarkdownNode) => string;
  readonly positionOf: (offset: number) => Position;
  readonly report: (report: Report) => void;
}

/** Callbacks a rule registers per Markdown node type, on entry or on exit. */
export type Visitors = Readonly<
  Partial<Record<NodeType | `${NodeType}:exit`, (node: MarkdownNode) => void>>
>;

/** Script rule for Markdown: its description and how it builds visitors for a file. */
export interface Rule {
  readonly meta: { readonly description: string; readonly tags?: readonly string[] };
  readonly create: (context: RuleContext) => Visitors;
}

/** Plugins implemented in the native linter rather than in script. */
export type BuiltinPlugin = "agnix";

/** Named set of script rules or a reference to a native plugin. */
export interface Plugin {
  readonly rules?: Readonly<Record<string, Rule>>;
  readonly builtin?: BuiltinPlugin;
}

/** Rule settings that apply only to files matching some globs. */
export interface Override {
  readonly files: readonly string[];
  readonly rules: Readonly<Record<string, RuleEntry>>;
}

/**
 * Configuration of the Markdown linter: inherited configs, plugins, rules, ignores, overrides and
 * run switches.
 */
export interface Y8Config {
  readonly extends?: readonly Y8Config[];
  readonly plugins?: Readonly<Record<string, Plugin>>;
  readonly rules?: Readonly<Record<string, RuleEntry>>;
  readonly ignores?: readonly string[];
  readonly inlineConfig?: boolean;
  readonly reportUnusedDirectives?: boolean;
  readonly cache?: boolean;
  readonly overrides?: readonly Override[];
}

/** Finding y8 prints: where it is, which rule produced it, its message and severity. */
export interface Diagnostic {
  readonly path: string;
  readonly line: number;
  readonly column?: number;
  readonly length?: number;
  readonly rule: string;
  readonly message: string;
  readonly detail?: string;
  readonly context?: string;
  readonly severity: Exclude<Severity, "off">;
}
