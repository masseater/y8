import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { waitForSpans } from "@r_masseater/workers-otel/vitest-otlp";
import {
  Array as Arr,
  Config,
  Effect,
  FileSystem,
  Layer,
  ManagedRuntime,
  Path,
  pipe,
} from "effect";
import { FetchHttpClient } from "effect/http";
import { Otlp, OtlpSerialization } from "effect/observability";
import { afterAll, expect, test, vi } from "vite-plus/test";

import { lint } from "./index.ts";
import { definePlugin, defineRule } from "./rules.ts";

/**
 * Node file system and path runtime shared by the tests and disposed after them.
 * @hime5 y8.test.telemetry.services
 */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/**
 * Count of built-in rule spans the Rust side exports for one lint of a Markdown file.
 * @hime5 y8.test.telemetry.builtin-rules
 */
const BUILTIN_RULES = 53;

/**
 * One entry span is expected per lint call under the caller's trace.
 * @hime5 y8.test.telemetry.entry-spans
 */
const ENTRY_SPANS = 1;

/**
 * Scoped temporary repository holding a single Markdown heading file to lint.
 * @hime5 y8.test.telemetry.temp-root
 */
const tempRoot = Effect.gen(function* tempRoot() {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fileSystem.makeTempDirectoryScoped();
  yield* fileSystem.writeFileString(path.join(root, "a.md"), "# A\n");
  return root;
});

test("exports to the endpoint set now, after a call made while another endpoint was set", () =>
  Effect.gen(function* movedEndpoint() {
    const root = yield* tempRoot;
    const endpoint = yield* Config.String("OTEL_EXPORTER_OTLP_ENDPOINT");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:9");
    yield* lint({ root, files: ["a.md"] });
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", endpoint);
    const caller = yield* Effect.makeSpanScoped("caller");
    yield* lint({ root, files: ["a.md"] }).pipe(Effect.withParentSpan(caller));
    const entries = yield* waitForSpans({
      where: (span) => span.traceId === caller.traceId && span.name === "y8.lint_paths",
    });

    expect(entries).toHaveLength(ENTRY_SPANS);
  }).pipe(Effect.scoped, services.runPromise));

test("the Rust side exports its spans under the caller's trace", () =>
  Effect.gen(function* traced() {
    const root = yield* tempRoot;
    const caller = yield* Effect.makeSpanScoped("caller");
    yield* lint({ root, files: ["a.md"] }).pipe(Effect.withParentSpan(caller));
    const rules = yield* waitForSpans({
      where: (span) => span.traceId === caller.traceId && span.name === "y8.rule",
      count: BUILTIN_RULES,
    });

    expect(rules).toHaveLength(BUILTIN_RULES);
    expect(
      pipe(
        rules,
        Arr.every((span) => span.resource["service.name"] === "y8"),
      ),
    ).toBe(true);

    const entries = yield* waitForSpans({
      where: (span) => span.traceId === caller.traceId && span.name === "y8.lint_paths",
    });

    expect(entries).toHaveLength(ENTRY_SPANS);
  }).pipe(Effect.scoped, services.runPromise));

/**
 * Line where the script rule's heading finding is expected.
 * @hime5 y8.test.telemetry.first-line
 */
const FIRST_LINE = 1;

/**
 * Column where the script rule's heading finding is expected.
 * @hime5 y8.test.telemetry.first-column
 */
const FIRST_COLUMN = 1;

/**
 * Spans expected when the syntax tree is handed to TypeScript rules and those rules run.
 * @hime5 y8.test.telemetry.transfer-spans
 */
const TRANSFER_SPANS = ["y8.encode_tree", "y8.to_js", "y8.script_rules"];

/**
 * Node services plus an OTLP exporter configured from the environment, so the test run exports its
 * own spans.
 * @hime5 y8.test.telemetry.traced-layer
 */
const traced = Layer.mergeAll(
  nodeServices,
  Otlp.layerFromConfig({ resource: { serviceName: "y8-test" } }).pipe(
    Layer.provide(OtlpSerialization.layerJson),
    Layer.provide(FetchHttpClient.layer),
  ),
);

/**
 * Script rule reporting every heading, used to prove TypeScript rules receive the tree.
 * @hime5 y8.test.telemetry.visited-rule
 */
const visited = defineRule({
  meta: { description: "Reports every heading" },
  create: (context) => ({
    heading: (node): void => {
      context.report({ node, message: "heading" });
    },
  }),
});

/**
 * Lints the temporary file with the heading-reporting script rule turned on, inside a caller span.
 * @hime5 y8.test.telemetry.lint-with-script-rule
 */
const lintWithScriptRule = Effect.gen(function* withScriptRule() {
  const root = yield* tempRoot;
  return yield* lint({
    root,
    files: ["a.md"],
    config: {
      plugins: { local: definePlugin({ rules: { visited } }) },
      rules: { "local/visited": "error" },
    },
  }).pipe(Effect.withSpan("caller"));
}).pipe(Effect.scoped);

test("passing the tree to TypeScript rules and running them is traced", () =>
  Effect.gen(function* tracedRun() {
    const runtime = ManagedRuntime.make(traced);
    const diagnostics = yield* Effect.promise(() => runtime.runPromise(lintWithScriptRule));
    yield* Effect.promise(() => runtime.dispose());

    expect(
      pipe(
        diagnostics,
        Arr.filter(({ rule }) => rule === "local/visited"),
        Arr.map(({ line, column }) => [line, column]),
      ),
    ).toStrictEqual([[FIRST_LINE, FIRST_COLUMN]]);

    const spans = yield* waitForSpans({
      where: (span) => Arr.contains(TRANSFER_SPANS, span.name),
      count: TRANSFER_SPANS.length,
    });
    const names = pipe(
      spans,
      Arr.map(({ name }) => name),
    );

    expect(new Set(names)).toStrictEqual(new Set(TRANSFER_SPANS));
  }).pipe(services.runPromise));
