import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { installAll } from "@r_masseater/vpa";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { Array as Arr, Effect, ManagedRuntime, String as Str, pipe } from "effect";
import { afterAll, describe, expect, test } from "vite-plus/test";

import { definePlugin, defineRule, headingOf, numberOption, y8 } from "#/index.ts";
import type { Rule } from "#/run-rules/index.ts";

import {
  HEADING_DOCUMENT,
  HEADING_EXPECTED,
  HEADING_MAX,
} from "./write-markdown-rules.test.fixture.ts";

type ToolError = Effect.Error<typeof installAll>;

type Needs = Effect.Services<ReturnType<typeof lintFiles>>;

/** @hime5 y8.test.skill-tasks.rule-services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 y8.test.skill-tasks.default-max */
const DEFAULT_MAX = 40;

/** @hime5 y8.test.skill-tasks.max-length */
const maxLength = numberOption({ key: "max", fallback: DEFAULT_MAX });

/** @hime5 y8.test.skill-tasks.segmenter */
const SEGMENTER = new Intl.Segmenter();

const lengthOf = (text: string): number => Arr.fromIterable(SEGMENTER.segment(text)).length;

const linesReportedBy = (
  rule: Rule,
): Effect.Effect<readonly (number | undefined)[], ToolError, Needs> =>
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
  create: (context) => {
    const max = maxLength(context);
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
  create: (context) => {
    const max = maxLength(context);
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

describe("skill task: write-markdown-rules", () => {
  test("the write-markdown-rules solution reports only the long heading", () =>
    Effect.gen(function* solution() {
      const lines = yield* linesReportedBy(SOLUTION);

      expect(lines).toStrictEqual(HEADING_EXPECTED);
    }).pipe(services.runPromise));

  test("the grader rejects a rule that slices context.text with byte offsets", () =>
    Effect.gen(function* mistake() {
      const lines = yield* linesReportedBy(BYTE_SLICE);

      expect(lines).not.toStrictEqual(HEADING_EXPECTED);
    }).pipe(services.runPromise));
});
