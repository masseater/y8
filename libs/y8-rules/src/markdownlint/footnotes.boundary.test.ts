import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles, testRepository } from "@r_masseater/vpa-lintframe/testing";
import { fixTool } from "@r_masseater/vpa/run";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, FileSystem, Option, String as Str, pipe } from "effect";

import { markdownlint } from "./index.ts";

/** @hime5 y8-rules.test.footnotes.undefined-call */
const UNDEFINED = "markdownlint/MD052";

/** @hime5 y8-rules.test.footnotes.unused-definition */
const UNUSED = "markdownlint/MD053";

type Finding = Effect.Success<ReturnType<typeof lintFiles>>[number];

const footnotesOf = (findings: readonly Finding[]): readonly string[] =>
  pipe(
    findings,
    Arr.filter(({ rule }) => rule === UNDEFINED || rule === UNUSED),
    Arr.map(({ line, column, rule }) => `${String(line)}:${String(column)} ${rule}`),
    Arr.sortBy(Str.Order),
  );

/** @hime5 y8-rules.test.footnotes.misspelled */
const MISSPELLED =
  "# Tools\n\nTeams look back.[^codmon-retrospectve]\n\n[^codmon-retrospective]: How a team looks back.\n";

/** @hime5 y8-rules.test.footnotes.leading-nowhere */
const LEADING_NOWHERE = [
  {
    name: "a misspelled footnote and the definition it misses",
    text: MISSPELLED,
    found: [`3:17 ${UNDEFINED}`, `5:1 ${UNUSED}`],
  },
  {
    name: "a footnote without any definition",
    text: "# A\n\n見る[^none]。\n",
    found: [`3:3 ${UNDEFINED}`],
  },
  {
    name: "a footnote without a definition after an image mark, a bracket or another footnote",
    text: "# A\n\n![^a] and [[^b]] and [^c][^d]\n",
    found: [`3:12 ${UNDEFINED}`, `3:2 ${UNDEFINED}`, `3:22 ${UNDEFINED}`, `3:26 ${UNDEFINED}`],
  },
  {
    name: "a footnote without a definition after an escaped backslash",
    text: "# A\n\nText\\\\[^a]\n",
    found: [`3:7 ${UNDEFINED}`],
  },
  {
    name: "a footnote without a definition in a list, a quote, a table and emphasis",
    text: "# A\n\n- [^a]\n\n> [^b]\n\n| a |\n| --- |\n| [^c] |\n\n_[^d]_\n",
    found: [`11:2 ${UNDEFINED}`, `3:3 ${UNDEFINED}`, `5:3 ${UNDEFINED}`, `9:3 ${UNDEFINED}`],
  },
  {
    name: "a definition that no text refers to",
    text: "# A\n\nText.\n\n[^note]: Kept for later.\n",
    found: [`5:1 ${UNUSED}`],
  },
  {
    name: "a definition that repeats another",
    text: "# A\n\nText.[^note]\n\n[^note]: First.\n\n[^note]: Second.\n",
    found: [`7:1 ${UNUSED}`],
  },
];

layer(nodeServices)("footnotes that lead nowhere", (it) => {
  it.effect.each(LEADING_NOWHERE)("$name is reported without a fix", ({ text, found }) =>
    Effect.gen(function* reported() {
      const findings = yield* lintFiles(y8(), {
        files: { "a.md": text },
        settings: markdownlint(),
      });

      expect(footnotesOf(findings)).toStrictEqual(found);
      expect(
        pipe(
          findings,
          Arr.filter(({ fix }) => Option.isSome(Option.fromUndefinedOr(fix))),
        ),
      ).toStrictEqual([]);
    }),
  );

  it.effect("y8 --fix keeps the definition that a misspelled footnote misses", () =>
    Effect.gen(function* fixed() {
      const fileSystem = yield* FileSystem.FileSystem;
      const presets = new URL("./index.ts", import.meta.url).href;
      const { root } = yield* testRepository(y8(), {
        "vite.config.ts": `import { markdownlint } from "${presets}";\n\nexport default { y8: markdownlint() };\n`,
        "a.md": `${MISSPELLED}\nTrailing spaces \n`,
      });
      const { findings } = yield* fixTool(y8(), root);
      const written = yield* fileSystem.readFileString(`${root}/a.md`);

      expect(written).toBe(`${MISSPELLED}\nTrailing spaces\n`);
      expect(footnotesOf(findings)).toStrictEqual([`3:17 ${UNDEFINED}`, `5:1 ${UNUSED}`]);
    }),
  );
});

layer(nodeServices)("text that only looks like a footnote", (it) => {
  it.effect.each([
    { name: "a footnote with a definition", text: "Text.[^Note]\n\n[^note]: A note.\n" },
    {
      name: "a footnote that only another footnote refers to",
      text: "Text.[^a]\n\n[^a]: See [^b].\n[^b]: The end.\n",
    },
    { name: "a character class in a code span", text: "Match `[^a-z]+` here.\n" },
    { name: "a character class in fenced code", text: "```sh\ngrep '[^a-z]' a.txt\n```\n" },
    { name: "a character class in indented code", text: "Text.\n\n    grep '[^a-z]' a.txt\n" },
    { name: "brackets on lines of their own in code", text: "```json\n[\n^a\n]\n```\n" },
    { name: "an escaped footnote", text: "Write \\[^note] here.\n" },
    { name: "a character class of a bracket", text: "Match [^\\]] and [^\\[] here.\n" },
    { name: "a character class of a named class", text: "Match [^[:space:]] here.\n" },
    { name: "a character class of a space", text: "Match [^ ] and [^a b] here.\n" },
    { name: "an empty label", text: "Match [^] here.\n" },
    {
      name: "a character class cut by a table cell",
      text: "| a | b |\n| - | - |\n|[^a|b]|\n",
    },
    { name: "a formula", text: "The sum $x[^2]$ grows.\n\n$$\nx[^2]\n$$\n" },
    { name: "HTML", text: "<p>\n[^a]\n</p>\n\nText <!-- [^a] --> here.\n" },
    { name: "a link whose text looks like a footnote", text: "Read [^a](https://example.com).\n" },
    { name: "a URL", text: "Open <https://example.com/[^a]>.\n" },
    { name: "the frontmatter", text: '---\npattern: "[^a]"\n---\n\nText.\n' },
  ])("$name is not taken for a footnote without a definition", ({ text }) =>
    Effect.gen(function* passed() {
      const findings = yield* lintFiles(y8(), {
        files: { "a.md": text },
        settings: markdownlint(),
      });

      expect(footnotesOf(findings)).toStrictEqual([]);
    }),
  );
});
