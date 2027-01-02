import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { array, constantFrom, record } from "fast-check";

import { linksIn } from "./links-in.ts";

/** @hime5 y8.test.links.runs */
const RUNS = 200;

/** @hime5 y8.test.links.first-line */
const FIRST_LINE = 1;

/** @hime5 y8.test.links.max-blocks */
const MAX_BLOCKS = 8;

/** @hime5 y8.test.links.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [FIRST_LINE];

/** @hime5 y8.test.links.checkpoint */
const LINKS = "links";

/** @hime5 y8.test.links.path */
const PATH = "docs/a.md";

/** @hime5 y8.test.links.line */
interface Line {
  readonly text: string;
  readonly links: readonly string[];
}

const plain = (text: string): Line => ({ text, links: [] });

/** @hime5 y8.test.links.blocks */
const BLOCKS: readonly (readonly Line[])[] = [
  [{ text: "## See [msch](github:o/r)", links: ["github:o/r"] }],
  [
    plain("Text and"),
    { text: "[one](a.md) and <npm:effect@4.0.0>.", links: ["a.md", "npm:effect@4.0.0"] },
  ],
  [plain("- 日本語"), { text: "- [site](https://example.com)", links: ["https://example.com"] }],
  [{ text: "> 😀 [quoted](b.md#top)", links: ["b.md#top"] }],
  [plain("1. text"), plain(""), { text: "   - [deep](<c d.md>)", links: ["c d.md"] }],
  [{ text: "Write to <a@b.example>.", links: ["mailto:a@b.example"] }],
  [plain("```md"), plain("[no](github:o/r)"), plain("```")],
  [plain("`[no](a.md)`")],
  [plain("![logo](logo.svg)")],
  [plain("<!-- [no](a.md) -->")],
];

/** @hime5 y8.test.links.block */
const block = constantFrom(...BLOCKS);

oracleProperty({
  id: "y8.links-in",
  owns: ["src/links/links-in.ts#linksIn"],
  law: {
    statement:
      "linksIn lists the destination and the line of every link and autolink of a file in the order they are written, and nothing written in code, in a comment or as an image.",
    authority: "The link nodes that the write-markdown-rules skill documents for rules.",
    limits: "Files are built from a list of blocks with a blank line after each.",
  },
  histories: {
    arbitrary: record({
      ending: constantFrom("\n", "\r\n"),
      blocks: array(block, { maxLength: MAX_BLOCKS }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ blocks }) =>
    pipe(
      blocks,
      Arr.flatMap((lines) => [...lines, plain("")]),
      Arr.flatMap(({ links }, index) =>
        pipe(
          links,
          Arr.map((destination) => ({ path: PATH, line: index + FIRST_LINE, destination })),
        ),
      ),
    ),
  driver: ({ ending, blocks }, observe) => {
    const text = pipe(
      blocks,
      Arr.flatMap((lines) => [...lines, plain("")]),
      Arr.map((line) => line.text),
      Arr.join(ending),
    );
    return Effect.gen(function* driver() {
      const found = yield* linksIn([{ path: PATH, text }]);
      observe(LINKS, [...found]);
    }).pipe(Effect.provide(nodeServices), Effect.runPromise);
  },
  check: (_plan, observations, expected) => {
    const links = pipe(
      observations,
      Arr.findFirst(({ checkpoint }) => checkpoint === LINKS),
      Option.map(({ value }) => value),
      Option.getOrUndefined,
    );
    return differs(LINKS, "links and their lines", links, expected) ?? pass;
  },
});
