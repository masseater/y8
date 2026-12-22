import { Schema } from "effect";

/** @hime5 y8.settings.own */
export const OwnSchema = Schema.Struct({
  inlineConfig: Schema.optionalKey(Schema.Boolean),
  reportUnusedDirectives: Schema.optionalKey(Schema.Boolean),
});

export type Own = typeof OwnSchema.Type;
