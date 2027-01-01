import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { Array as Arr, Effect, Schema, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { definePlugin, defineRule, headingOf, y8 } from "#/index.ts";
import type { Linted } from "#/lint.test.fixture.ts";
import type { Rule } from "#/run-rules/index.ts";

import {
  HEADING_DOCUMENT,
  HEADING_EXPECTED,
  HEADING_MAX,
} from "./write-markdown-rules.test.fixture.ts";

/** @hime5 y8.test.skill-tasks.default-max */
const DEFAULT_MAX = 40;

/** @hime5 y8.test.skill-tasks.max-length */
const MaxLengthSchema = Schema.Finite.pipe(
  Schema.withDecodingDefaultKey(Effect.succeed(DEFAULT_MAX)),
);

/** @hime5 y8.test.skill-tasks.segmenter */
const SEGMENTER = new Intl.Segmenter();

const lengthOf = (text: string): number => Arr.fromIterable(SEGMENTER.segment(text)).length;

const linesReportedBy = (rule: Rule): Linted<readonly (number | undefined)[]> =>
  lintFiles(y8(), {
    files: { "doc.md": HEADING_DOCUMENT },
    settings: {
      plugins: { local: definePlugin({ rules: { "heading-length": rule } }) },
      rules: { "local/heading-length": ["error", { max: HEADING_MAX }] },
    },
  }).pipe(
    Effect.map((found) =>
      pipe(
        found,
        Arr.filter(({ rule: id }) => id === "local/heading-length"),
        Arr.map(({ line }) => line),
      ),
    ),
  );

/** @hime5 y8.test.skill-tasks.solution-rule */
const SOLUTION = defineRule({
  meta: { description: "Headings stay short" },
  options: Schema.Struct({ max: MaxLengthSchema }),
  create: (context) => {
    const { max } = context.options;
    return {
      heading: (node): void => {
        const length = lengthOf(headingOf(context)(node).text);
        if (length > max) {
          context.report({ node, message: `Heading has ${String(length)} characters` });
        }
      },
    };
  },
});

/** @hime5 y8.test.skill-tasks.byte-slice-rule */
const BYTE_SLICE = defineRule({
  meta: { description: "Headings stay short" },
  options: Schema.Struct({ max: MaxLengthSchema }),
  create: (context) => {
    const { max } = context.options;
    return {
      heading: (node): void => {
        const text = pipe(
          context.text,
          Str.slice(node.start, node.end),
          Str.replace(/^#+\s*/u, ""),
          Str.trim,
        );
        const length = lengthOf(text);
        if (length > max) {
          context.report({ node, message: `Heading has ${String(length)} characters` });
        }
      },
    };
  },
});

layer(nodeServices)((it) => {
  it.effect("the write-markdown-rules solution reports only the long heading", () =>
    Effect.gen(function* solution() {
      const lines = yield* linesReportedBy(SOLUTION);

      expect(lines).toStrictEqual(HEADING_EXPECTED);
    }),
  );

  it.effect("the grader rejects a rule that slices context.text with byte offsets", () =>
    Effect.gen(function* mistake() {
      const lines = yield* linesReportedBy(BYTE_SLICE);

      expect(lines).not.toStrictEqual(HEADING_EXPECTED);
    }),
  );
});
