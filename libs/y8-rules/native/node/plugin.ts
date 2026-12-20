import type { NativePlugin } from "@r_masseater/vpa-lintframe";
import { nativePlugin } from "@r_masseater/y8";

/** @hime5 y8-rules.native.native */
export const native: NativePlugin = nativePlugin(import.meta.url);
