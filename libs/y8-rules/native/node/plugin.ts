import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { nativePlugin } from "@r_masseater/y8";

type NativePlugin = ReturnType<ReturnType<typeof defineLinter>["nativePlugin"]>;

/** @hime5 y8-rules.native.native */
export const native: NativePlugin = nativePlugin(import.meta.url);
