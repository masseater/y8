import type { Plugin, Rule } from "#/config/index.ts";

/**
 * Gives a custom Markdown rule its type, so the checker validates its shape where it is written.
 */
export const defineRule = (rule: Rule): Rule => rule;

/** Gives a set of custom rules its type, so the checker validates its shape where it is written. */
export const definePlugin = (plugin: Plugin): Plugin => plugin;
