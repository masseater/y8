import type { defineTool, installAll } from "@r_masseater/vpa";
import { markdown, openLanguage } from "@r_masseater/vpa-lintframe/tree";
import type { Effect, Option } from "effect";

/** @stability experimental */
export type ToolError = Effect.Error<typeof installAll>;

/** @stability experimental */
export type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

type Kinds = NonNullable<ReturnType<typeof markdown>["kinds"]>;

/** @stability experimental */
export type OpenedMarkdown = Effect.Success<ReturnType<typeof openLanguage<Kinds>>>;

/** @hime5 y8.read-markdown.read-tree */
export type ReadTree = Effect.Success<ReturnType<OpenedMarkdown["readTrees"]>>[number];

/** @hime5 y8.read-markdown.document */
export type Document = Option.Option.Value<ReturnType<ReadTree["document"]>>;

export type SourceFile = Parameters<OpenedMarkdown["parseTrees"]>[0][number];

export type Fix = ReturnType<OpenedMarkdown["placeFixes"]>[number];

export type Position = ReturnType<Document["source"]["positionOf"]>;

export type MarkdownNode = Document["source"]["ast"];

export type NodeType = MarkdownNode["type"];

export type NodeOf<Type extends NodeType> = Extract<MarkdownNode, { readonly type: Type }>;

/** @hime5 y8.read-markdown.link-data */
export type LinkData = NodeOf<"link">["data"];

/** @hime5 y8.read-markdown.visit-key */
export type VisitKey = NodeType | `${NodeType}:exit`;

/** @hime5 y8.read-markdown.handler */
export type Handler = (node: MarkdownNode) => void;

/** @stability experimental */
export const openMarkdown: Effect.Effect<OpenedMarkdown, ToolError, ToolServices> =
  openLanguage(markdown());
