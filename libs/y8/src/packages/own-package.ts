import { parent } from "@r_masseater/quinvaro";
import { Option, pipe } from "effect";

import type { PackageManifest } from "#/read-project/index.ts";
import type { RuleContext } from "#/run-rules/index.ts";

export const ownPackage = ({ filename, manifest }: RuleContext): Option.Option<PackageManifest> =>
  pipe(
    Option.fromUndefinedOr(manifest),
    Option.filter(({ directory }) => directory === parent(filename)),
  );
