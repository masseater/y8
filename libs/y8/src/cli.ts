import { formatDiagnostic as format, runCli as runLinter } from "@r_masseater/lint-host";
import manifest from "@r_masseater/y8/package.json" with { type: "json" };

import { failedWith } from "#/errors.ts";

import { lint } from "./index.ts";
import { markdownPathspecs, y8Section } from "./section.ts";

/**
 * Entry point of the executable that runs the shared linter command line with the y8 settings
 * section.
 */
export const runCli = (): void => {
  runLinter({
    name: "y8",
    version: manifest.version,
    description: manifest.description,
    section: y8Section,
    pathspecs: markdownPathspecs,
    lint,
    format,
    failWith: failedWith,
  });
};
