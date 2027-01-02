import { runningRule } from "@r_masseater/vpa-lintframe";
import { Effect, Option, pipe } from "effect";

import type { ToolError } from "#/read-markdown/index.ts";

/** @hime5 y8.naming-rule.as-rule */
export type AsRule = (
  id: string,
) => <Given, Value>(call: (given: Given) => Value) => (given: Given) => Value;

/**
 * @internal
 */
export const namingRule = <Value>(
  file: string,
  run: (asRule: AsRule) => Value,
): Effect.Effect<Value, ToolError> =>
  Effect.suspend(() => {
    let running = Option.none<string>();
    const asRule: AsRule = (id) => {
      const named = Option.some(id);
      return (call) => (given) => {
        running = named;
        const value = call(given);
        running = Option.none();
        return value;
      };
    };
    return Effect.sync(() => run(asRule)).pipe(
      Effect.catchDefect((defect) =>
        pipe(
          running,
          Option.match({
            onNone: () => Effect.die(defect),
            onSome: (id) => Effect.die(defect).pipe(runningRule({ id, file })),
          }),
        ),
      ),
    );
  });
