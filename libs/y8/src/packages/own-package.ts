import { Option, pipe } from "effect";

import { directoryOf } from "#/links/index.ts";
import type { PackageManifest } from "#/read-project/index.ts";
import type { RuleContext } from "#/run-rules/index.ts";

export const ownPackage = ({ filename, manifest }: RuleContext): Option.Option<PackageManifest> =>
  pipe(
    Option.fromUndefinedOr(manifest),
    Option.filter(({ directory }) => directory === directoryOf(filename)),
  );
