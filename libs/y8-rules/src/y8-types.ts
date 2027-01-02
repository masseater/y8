import type { definePlugin, defineRule } from "@r_masseater/y8";

/** @internal */
export type Rule = Parameters<typeof definePlugin>[0]["rules"][string];

/** @internal */
export type RuleContext = Parameters<Parameters<typeof defineRule>[0]["create"]>[0];

/** @internal */
export type PackageManifest = NonNullable<RuleContext["manifest"]>;

/** @internal */
export type MarkdownNode = RuleContext["root"];
