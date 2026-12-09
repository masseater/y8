export { lint } from "./lint.ts";
export { linksIn } from "#/run-rules/index.ts";
export type { LinkAt } from "#/run-rules/index.ts";
export { NO_PATH, describeReference, referenceOf } from "#/check-documents/index.ts";
export type { GithubReference, NpmReference, Reference } from "#/check-documents/index.ts";
export type { LintInput } from "./lint.ts";
export { Y8Error } from "#/errors.ts";
export { TAG } from "#/native/index.ts";
export type {
  Diagnostic,
  Frontmatter,
  Override,
  PackageManifest,
  MarkdownNode,
  Y8Config,
  Plugin,
  Position,
  Report,
  Rule,
  RuleContext,
  RuleEntry,
  RuleOptions,
  Severity,
  Visitors,
} from "#/config/index.ts";
