import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { Effect, ManagedRuntime, Option } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import {
  definePlugin,
  defineRule,
  numberOption,
  stringListsOption,
  stringOption,
  stringsOption,
  y8,
} from "./index.ts";

/** @hime5 y8.test.options.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

const maxOf = numberOption({ key: "max", fallback: 40 });

const wordsOf = stringsOption({ key: "words", fallback: ["fallback"] });

const nameOf = stringOption("name");

const groupsOf = stringListsOption("groups");

/** @hime5 y8.test.options.wrong */
const WRONG = false;

test.each([
  {
    given: "values of the right type",
    values: { max: 0, words: ["a", "b"], name: "", groups: [["a"], [], ["b", "c"]] },
    read: { max: 0, words: ["a", "b"], name: "", groups: [["a"], [], ["b", "c"]] },
  },
  {
    given: "values of the wrong type",
    values: { max: "1", words: "a", name: WRONG, groups: { first: ["b"] } },
    read: { max: 40, words: ["fallback"], name: "none", groups: [] },
  },
  {
    given: "lists that hold items of the wrong type",
    values: { words: ["a", WRONG], groups: [["a", WRONG], "b"] },
    read: { max: 40, words: ["a"], name: "none", groups: [["a"]] },
  },
  {
    given: "no options",
    values: {},
    read: { max: 40, words: ["fallback"], name: "none", groups: [] },
  },
])("the option helpers read $given", ({ values, read }) =>
  Effect.gen(function* readOptions() {
    const seen: unknown[] = [];
    const options = defineRule({
      meta: { description: "Reads its options" },
      create: (context) => ({
        document: (): void => {
          seen.push({
            max: maxOf(context),
            words: wordsOf(context),
            name: Option.getOrElse(nameOf(context), () => "none"),
            groups: groupsOf(context),
          });
        },
      }),
    });
    yield* lintFiles(y8(), {
      files: { "a.md": "# A\n" },
      settings: {
        plugins: { local: definePlugin({ rules: { options } }) },
        rules: { "local/options": ["error", values] },
      },
    });

    expect(seen).toStrictEqual([read]);
  }).pipe(services.runPromise),
);
