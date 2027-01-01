import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles, testRepository } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { agnix } from "./index.ts";

type Finding = Effect.Success<ReturnType<typeof lintFiles>>[number];

const placesOf = (findings: readonly Finding[]): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ file, line, column, rule }) => `${file}:${String(line)}:${String(column)} ${rule}`),
    Arr.sortBy(Str.Order),
  );

/** @hime5 y8-rules.test.agnix.skill-parts */
interface SkillParts {
  readonly frontmatter: readonly string[];
  readonly body?: string;
}

const skillOf = ({ frontmatter, body = "# Read files\n" }: SkillParts): string =>
  pipe(["---", ...frontmatter, "---", "", body], Arr.join("\n"));

/** @hime5 y8-rules.test.agnix.within-limit */
const WITHIN_LIMIT = 40_000;

/** @hime5 y8-rules.test.agnix.over-limit */
const OVER_LIMIT = 40_001;

/** @hime5 y8-rules.test.agnix.named */
const NAMED = ["name: read-files", "description: Reads files. Use when a file must be read."];

/** @hime5 y8-rules.test.agnix.kept-rules */
const KEPT_RULES = [
  {
    name: "a skill name that agent-md-rules reports",
    files: {
      "skills/read-files/SKILL.md": skillOf({
        frontmatter: ["name: Read_Files", "description: Reads files."],
      }),
    },
    found: [],
  },
  {
    name: "an instruction file whose few lines hold as many characters as Claude Code loads",
    files: { "CLAUDE.md": Str.repeat(WITHIN_LIMIT)("x") },
    found: [],
  },
  {
    name: "an instruction file whose few lines hold more characters than Claude Code loads",
    files: { "CLAUDE.md": Str.repeat(OVER_LIMIT)("x") },
    found: ["CLAUDE.md:1:1 agnix/CC-MEM-022"],
  },
  {
    name: "an imported file that holds more characters than Claude Code loads",
    files: { "CLAUDE.md": "# A\n\n@guide.md\n", "guide.md": Str.repeat(OVER_LIMIT)("x") },
    found: ["CLAUDE.md:3:1 agnix/CC-MEM-022"],
  },
  {
    name: "a tool that does not exist in allowed-tools",
    files: {
      "skills/read-files/SKILL.md": skillOf({
        frontmatter: [...NAMED, "allowed-tools: Read FooBar"],
      }),
    },
    found: ["skills/read-files/SKILL.md:4:1 agnix/CC-SK-008"],
  },
  {
    name: "a tool that does not exist in disallowed-tools",
    files: {
      "skills/read-files/SKILL.md": skillOf({
        frontmatter: [...NAMED, "disallowed-tools: Write, FooBar"],
      }),
    },
    found: ["skills/read-files/SKILL.md:4:1 agnix/CC-SK-008"],
  },
  {
    name: "a command in an example that runs when the skill loads",
    files: {
      "skills/read-files/SKILL.md": skillOf({
        frontmatter: NAMED,
        body: "```markdown\nBranch: !`git branch --show-current`\n```\n",
      }),
    },
    found: ["skills/read-files/SKILL.md:7:9 agnix/CC-SK-035"],
  },
  {
    name: "a code block of a skill that nothing closes",
    files: {
      "skills/read-files/SKILL.md": skillOf({
        frontmatter: NAMED,
        body: "# Read files\n\n```sh\ncat notes.md\n",
      }),
    },
    found: ["skills/read-files/SKILL.md:8:1 agnix/AS-028"],
  },
  {
    name: "a code block of a skill that shows a shorter fence",
    files: {
      "skills/read-files/SKILL.md": skillOf({
        frontmatter: NAMED,
        body: "# Read files\n\n````markdown\n```sh\n````\n",
      }),
    },
    found: [],
  },
  {
    name: "an imported file that does not exist",
    files: { "AGENTS.md": "# A\n\n@docs/none.md\n" },
    found: ["AGENTS.md:3:1 agnix/REF-001"],
  },
];

layer(nodeServices)("agnix leaves out the rules of agent-md-rules", (it) => {
  it.effect.each(KEPT_RULES)(
    "agnix reports only what agent-md-rules does not look at: $name",
    ({ files, found }) =>
      Effect.gen(function* kept() {
        const findings = yield* lintFiles(y8(), { files, settings: agnix() });

        expect(placesOf(findings)).toStrictEqual(found);
      }),
  );
});

layer(nodeServices)("places of agnix", (it) => {
  it.effect.each([
    {
      name: "Japanese text",
      files: { "AGENTS.md": "# A\n\n日本語の文 @docs/none.md を読む。\n" },
      found: ["AGENTS.md:3:7 agnix/REF-001"],
    },
    {
      name: "a character of two UTF-16 units",
      files: { "AGENTS.md": "# A\n\n😀 @docs/none.md\n" },
      found: ["AGENTS.md:3:4 agnix/REF-001"],
    },
    {
      name: "a byte order mark and CRLF",
      files: { "AGENTS.md": "\uFEFF日本語 @docs/none.md\r\n\r\n日本語 @docs/gone.md\r\n" },
      found: ["AGENTS.md:1:5 agnix/REF-001", "AGENTS.md:3:5 agnix/REF-001"],
    },
    {
      name: "a second byte order mark, which is part of the text",
      files: { "AGENTS.md": "\uFEFF\uFEFF日本語 @docs/none.md\n" },
      found: ["AGENTS.md:1:6 agnix/REF-001"],
    },
    {
      name: "a form feed and a vertical tab, which end a line for agnix alone",
      files: { "AGENTS.md": "# A\n\n日本\f語\u000B @docs/none.md\n\n@docs/gone.md\n" },
      found: ["AGENTS.md:3:7 agnix/REF-001", "AGENTS.md:5:1 agnix/REF-001"],
    },
    {
      name: "a command in a skill",
      files: {
        "skills/read-files/SKILL.md": skillOf({
          frontmatter: NAMED,
          body: "形\f\n\n```markdown\nいまの枝: !`git branch --show-current`\n```\n",
        }),
      },
      found: ["skills/read-files/SKILL.md:9:7 agnix/CC-SK-035"],
    },
  ])("agnix gives its places the way the other rules do, after $name", ({ files, found }) =>
    Effect.gen(function* places() {
      const findings = yield* lintFiles(y8(), { files, settings: agnix() });

      expect(placesOf(findings)).toStrictEqual(found);
    }),
  );
});

layer(nodeServices)("agnix and other files", (it) => {
  it.effect("a missing import of an imported file is reported in the imported file", () =>
    Effect.gen(function* imported() {
      const findings = yield* lintFiles(y8(), {
        files: {
          "AGENTS.md": "# A\n\n@docs/guide.txt\n",
          "docs/guide.txt": "\uFEFF日本語 @none.md\r\n\r\n日本語 @gone.md\r\n",
        },
        settings: agnix(),
      });

      expect(placesOf(findings)).toStrictEqual([
        "docs/guide.txt:1:5 agnix/REF-001",
        "docs/guide.txt:3:5 agnix/REF-001",
      ]);
    }),
  );

  it.effect.each([
    {
      name: "an imported file that appears",
      files: { "AGENTS.md": "# A\n\n@guide.md\n" },
      changed: { "guide.md": "# Guide\n" },
      before: ["AGENTS.md:3:1 agnix/REF-001"],
      after: [],
    },
    {
      name: "a manifest that gives a skill to another agent",
      files: { "custom/SKILL.md": skillOf({ frontmatter: [...NAMED, "allowed-tools: FooBar"] }) },
      changed: { "package.json": `{ "keywords": ["pi-package"], "pi": { "skills": ["custom"] } }` },
      before: ["custom/SKILL.md:4:1 agnix/CC-SK-008"],
      after: [],
    },
  ])("agnix follows the other files from one check to the next: $name", (given) =>
    Effect.gen(function* following() {
      const { write, lint } = yield* testRepository(y8(), given.files);
      const before = yield* lint(agnix());
      yield* write(given.changed);
      const after = yield* lint(agnix());

      expect(placesOf(before)).toStrictEqual(given.before);
      expect(placesOf(after)).toStrictEqual(given.after);
    }),
  );
});

layer(nodeServices)("settings of agnix", (it) => {
  it.effect("a rule of agnix can be turned off by its id", () =>
    Effect.gen(function* turnedOff() {
      const findings = yield* lintFiles(y8(), {
        files: { "AGENTS.md": "# A\n\n@docs/none.md\n" },
        settings: { extends: [agnix()], rules: { "agnix/REF-001": "off" } },
      });

      expect(findings).toStrictEqual([]);
    }),
  );

  it.effect.each(["error", "off"] as const)(
    "a rule of agnix that agent-md-rules already covers does not exist, even to set it to %s",
    (level) =>
      Effect.gen(function* removed() {
        const failure = yield* lintFiles(y8(), {
          files: { "a.md": "# A\n" },
          settings: { extends: [agnix()], rules: { "agnix/AS-004": level } },
        }).pipe(Effect.flip);

        expect(failure.message).toContain("agnix/AS-004");
      }),
  );
});
