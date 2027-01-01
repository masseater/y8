import { directoryOf, isPublished } from "@r_masseater/y8";
import { Option, Predicate, pipe } from "effect";

import type { PackageManifest, RuleContext } from "#/y8-types.ts";

const ownManifest = (context: RuleContext): Option.Option<PackageManifest> =>
  pipe(
    Option.fromNullishOr(context.manifest),
    Option.filter((manifest) => manifest.directory === directoryOf(context.filename)),
  );

export const publishedManifest = (context: RuleContext): Option.Option<PackageManifest> =>
  pipe(
    ownManifest(context),
    Option.filter(({ data }) => isPublished(data)),
  );

export const nameOf = (manifest: PackageManifest): Option.Option<string> =>
  pipe(Option.fromNullishOr(manifest.data["name"]), Option.filter(Predicate.isString));
