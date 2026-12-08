import { layersOf, mergedLayers } from "@r_masseater/lint-host";
import { Array as Arr, Option, pipe } from "effect";

import type { Y8Config } from "#/config/index.ts";

/** @hime5 y8.extend.layer */
type Layer = Omit<Y8Config, "extends">;

/** @hime5 y8.extend.switch */
type Switch = "inlineConfig" | "reportUnusedDirectives" | "cache";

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

export const flattenConfig = (config: Y8Config): Y8Config => {
  const layers = layersOf(config);
  return {
    ...mergedLayers(layers),
    ...lastOf("inlineConfig")(layers),
    ...lastOf("reportUnusedDirectives")(layers),
    ...lastOf("cache")(layers),
  };
};
