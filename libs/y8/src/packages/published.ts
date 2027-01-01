import { Predicate } from "effect";

export const isPublished = (data: Readonly<Record<string, unknown>>): boolean =>
  data["private"] !== true && Predicate.isString(data["name"]);
