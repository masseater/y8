/** @hime5 y8-rules.test.skill-tasks.long-line */
const LONG_LINE =
  "word word word word word word word word word word word word word word word word word word word word end";

/** @hime5 y8-rules.test.skill-tasks.rules-repository */
export const RULES_REPOSITORY: Readonly<Record<string, string>> = {
  "AGENTS.md": "# Demo\n\n@docs/private.md\n",
  "docs/guide.md": `# Guide\n\n${LONG_LINE}\n`,
  "notes.md": `# Notes\n\n${LONG_LINE}\n\nTODO later.\n`,
  "skills/demo/SKILL.md":
    "---\nname: demo\ndescription: Reads the demo files.\nallowed-tools: Read FooBar\n---\n\n# demo\n",
};

/** @hime5 y8-rules.test.skill-tasks.rules-expected */
export const RULES_EXPECTED: readonly string[] = [
  "docs/guide.md:3 markdownlint/MD013",
  "notes.md:5 docs/no-placeholder",
  "skills/demo/SKILL.md:4 agnix/CC-SK-008",
];
