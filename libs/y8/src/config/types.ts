import type { RuleEntry, RuleOptions, Severity } from "@r_masseater/lint-host";

import type { NodeType } from "#/native/index.ts";

export type { RuleEntry, RuleOptions, Severity } from "@r_masseater/lint-host";

/** @hime5 y8.types.position */
export interface Position {
  readonly line: number;
  readonly column: number;
}

/** @hime5 y8.types.markdown-node */
export interface MarkdownNode {
  readonly type: NodeType;
  readonly id: number;
  readonly start: number;
  readonly end: number;
  readonly parent: MarkdownNode | undefined;
  readonly children: readonly MarkdownNode[];
  readonly data: Readonly<Record<string, unknown>>;
}

/** @hime5 y8.types.report */
export interface Report {
  readonly message: string;
  readonly node?: MarkdownNode;
  readonly line?: number;
  readonly column?: number;
  readonly length?: number;
  readonly detail?: string;
}

/** @hime5 y8.types.frontmatter */
export type Frontmatter = Readonly<Record<string, unknown>>;

/** @hime5 y8.types.package-manifest */
export interface PackageManifest {
  readonly directory: string;
  readonly data: Readonly<Record<string, unknown>>;
}

/** @hime5 y8.types.project */
export interface Project {
  readonly readText: (path: string) => string | undefined;
  readonly exists: (path: string) => boolean;
  readonly under: (directory: string) => readonly string[];
  readonly manifestOf: (file: string) => PackageManifest | undefined;
}

/** @hime5 y8.types.rule-context */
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

/** @hime5 y8.types.visitors */
export type Visitors = Readonly<
  Partial<Record<NodeType | `${NodeType}:exit`, (node: MarkdownNode) => void>>
>;

/** @hime5 y8.types.rule */
export interface Rule {
  readonly meta: { readonly description: string; readonly tags?: readonly string[] };
  readonly create: (context: RuleContext) => Visitors;
}

/** @hime5 y8.types.builtin-plugin */
export type BuiltinPlugin = "agnix";

/** @hime5 y8.types.plugin */
export interface Plugin {
  readonly rules?: Readonly<Record<string, Rule>>;
  readonly builtin?: BuiltinPlugin;
}

/** @hime5 y8.types.override */
export interface Override {
  readonly files: readonly string[];
  readonly rules: Readonly<Record<string, RuleEntry>>;
}

/** @hime5 y8.types.y8-config */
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

/** @hime5 y8.types.diagnostic */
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
