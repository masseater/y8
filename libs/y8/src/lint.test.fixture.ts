import type { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import type { Effect } from "effect";

/** @stability experimental */
export type Linted<Value> = Effect.Effect<
  Value,
  Effect.Error<ReturnType<typeof lintFiles>>,
  Effect.Services<ReturnType<typeof lintFiles>>
>;
