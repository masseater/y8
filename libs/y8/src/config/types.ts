import type { defineLinter } from "@r_masseater/vpa-lintframe";
import type { Effect } from "effect";

import type { NodeType } from "#/native/index.ts";

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

type RuleOptions = Effect.Success<
  ReturnType<ReturnType<typeof defineLinter>["resolve"]>
>[number]["options"];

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
  readonly fix?: { readonly start: number; readonly end: number; readonly text: string };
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
export interface Rule extends RuleMeta {
  readonly meta: {
    readonly description: string;
    readonly readsOtherFiles?: boolean;
    readonly tags?: readonly string[];
  };
  readonly create: (context: RuleContext) => Visitors;
}
