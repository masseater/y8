import { Schema } from "effect";

/** Local alias of the Schema tagged error constructor that the y8 error class extends. */
const taggedError = Schema.TaggedError;

export class Y8Error extends taggedError<Y8Error, { readonly brand: unique symbol }>()("Y8Error", {
  message: Schema.String,
}) {}

/** Wraps an unknown failure in a y8 error whose message names what was being done. */
export const failedWith =
  (message: string) =>
  (cause: unknown): Y8Error =>
    Y8Error.make({ message: `${message}: ${String(cause)}` });
