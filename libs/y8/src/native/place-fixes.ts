import { Effect, pipe } from "effect";

import { native } from "./addon.ts";
import type { Native, ToolError } from "./addon.ts";

/** @stability experimental */
export const fixPlacer: Effect.Effect<Native["placeFixes"], ToolError> = pipe(
  native,
  Effect.map(({ placeFixes }) => placeFixes),
);
