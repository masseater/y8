/** @hime5 y8-rules.test.skill-tasks.preset-repository */
export const PRESET_REPOSITORY: Readonly<Record<string, string>> = {
  "package.json": `{ "name": "@scope/demo", "files": ["dist"] }`,
  "dist/index.js": "",
  "README.md":
    "# @scope/demo\n\nDemo turns notes into slides.\n\n```sh\nnpm i @scope/demo\n```\n\n## Features\n\nSlides, notes and themes.\n",
  "docs/guide.md":
    '# Guide\n\n<img src="../logo.svg" alt="logo" width="64">\n\n<details>\n\nMore text.\n\n</details>\n\nClone git@github.com:scope/demo.git and write to maintainer@example.com.\n',
  "docs/notes.md": "# Notes\n\nTODO write the notes.\n\nSee [the plan](plan.md).\n",
  "logo.svg": "<svg/>",
};

/** @hime5 y8-rules.test.skill-tasks.preset-expected */
export const PRESET_EXPECTED: readonly string[] = [
  "docs/notes.md:3 docs/no-placeholder",
  "docs/notes.md:5 docs/link-target-exists",
];

/** @hime5 y8-rules.test.skill-tasks.maintainer */
export const MAINTAINER = "maintainer@example.com";
