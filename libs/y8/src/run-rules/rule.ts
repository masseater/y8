import type { defineLinter } from "@r_masseater/vpa-lintframe";
import type { Effect } from "effect";

import type { MarkdownNode, NodeOf, NodeType, Position, VisitKey } from "#/native/index.ts";
import type { PackageManifest } from "#/read-project/index.ts";

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

type RuleOptions = Effect.Success<
  ReturnType<ReturnType<typeof defineLinter>["resolve"]>
>[number]["options"];

/** @hime5 y8.rule.report */
export interface Report {
  readonly message: string;
  readonly node?: MarkdownNode;
  readonly line?: number;
  readonly column?: number;
  readonly length?: number;
  readonly detail?: string;
  readonly fix?: { readonly start: number; readonly end: number; readonly text: string };
}

/** @hime5 y8.rule.frontmatter */
export type Frontmatter = Readonly<Record<string, unknown>>;

/** @hime5 y8.rule.rule-context */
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

export type VisitedBy<Key extends VisitKey> = Key extends `${infer Type extends NodeType}:exit`
  ? NodeOf<Type>
  : NodeOf<Extract<Key, NodeType>>;

/** @hime5 y8.rule.visitors */
export type Visitors = {
  readonly [Key in VisitKey]?: (node: VisitedBy<Key>) => void;
};

/** @hime5 y8.rule.rule */
export interface Rule extends RuleMeta {
  readonly meta: {
    readonly description: string;
    readonly readsOtherFiles?: boolean;
    readonly tags?: readonly string[];
  };
  readonly create: (context: RuleContext) => Visitors;
}
