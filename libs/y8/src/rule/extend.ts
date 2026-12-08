import { layersOf, mergedLayers } from "@r_masseater/lint-host";
import { Array as Arr, Option, pipe } from "effect";

import type { Y8Config } from "#/config/index.ts";

/** One config in an extends chain, after its own extends list has been followed. */
type Layer = Omit<Y8Config, "extends">;

/** Top-level settings where the last layer that sets them wins instead of being merged. */
type Switch = "inlineConfig" | "reportUnusedDirectives" | "cache";

/** Picks the value a setting has in the last layer that sets it, or nothing when no layer does. */
const lastOf =
  (key: Switch) =>
  (layers: readonly Layer[]): Partial<Pick<Y8Config, Switch>> =>
    pipe(
      layers,
      Arr.findLast((layer) => Option.fromNullishOr(layer[key])),
      Option.match({
        onNone: () => ({}),
        onSome: (value) => ({ [key]: value }),
      }),
    );

/**
 * Resolves a config's extends chain into one config, merging rules and keeping the last value of
 * each switch.
 */
export const flattenConfig = (config: Y8Config): Y8Config => {
  const layers = layersOf(config);
  return {
    ...mergedLayers(layers),
    ...lastOf("inlineConfig")(layers),
    ...lastOf("reportUnusedDirectives")(layers),
    ...lastOf("cache")(layers),
  };
};
