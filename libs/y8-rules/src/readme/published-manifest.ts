import { isPublished, ownPackage } from "@r_masseater/y8";
import { Option, Predicate, pipe } from "effect";

import type { PackageManifest, RuleContext } from "#/y8-types.ts";

export const publishedManifest = (context: RuleContext): Option.Option<PackageManifest> =>
  pipe(
    ownPackage(context),
    Option.filter(({ data }) => isPublished(data)),
  );

export const nameOf = (manifest: PackageManifest): Option.Option<string> =>
  pipe(Option.fromNullishOr(manifest.data["name"]), Option.filter(Predicate.isString));
