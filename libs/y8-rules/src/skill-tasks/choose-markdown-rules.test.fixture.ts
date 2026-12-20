/** @hime5 y8-rules.test.skill-tasks.long-line */
const LONG_LINE =
  "word word word word word word word word word word word word word word word word word word word word end";

/** @hime5 y8-rules.test.skill-tasks.rules-repository */
export const RULES_REPOSITORY: Readonly<Record<string, string>> = {
  "docs/guide.md": `# Guide\n\n${LONG_LINE}\n`,
  "notes.md": `# Notes\n\n${LONG_LINE}\n\nTODO later.\n`,
  "skills/demo/SKILL.md": "---\nname: Demo\ndescription: I help you.\n---\n\n# demo\n",
};

/** @hime5 y8-rules.test.skill-tasks.rules-expected */
export const RULES_EXPECTED: readonly string[] = [
  "docs/guide.md:3 markdownlint/MD013",
  "notes.md:5 docs/no-placeholder",
  "skills/demo/SKILL.md:2 agnix/AS-017",
];
