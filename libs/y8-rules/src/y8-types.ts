import type { definePlugin, defineRule, y8 } from "@r_masseater/y8";

/** @internal */
export type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

/** @internal */
export type Rule = Parameters<typeof definePlugin>[0]["rules"][string];

/** @internal */
export type RuleContext = Parameters<Parameters<typeof defineRule>[0]["create"]>[0];

/** @internal */
export type PackageManifest = NonNullable<RuleContext["manifest"]>;

/** @internal */
export type MarkdownNode = RuleContext["root"];
