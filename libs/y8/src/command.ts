import { commandOf } from "@r_masseater/vpa/run";

import { y8 } from "./linter.ts";

/**
 * @hime5 y8.command
 * @internal
 */
export const command: ReturnType<typeof commandOf> = commandOf(y8());
