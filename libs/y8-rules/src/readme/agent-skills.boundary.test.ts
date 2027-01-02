import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, pipe } from "effect";

import { readme } from "./index.ts";

/** @hime5 y8-rules.test.agent-skills.rule */
const RULE = "readme/agent-skills";

/** @hime5 y8-rules.test.agent-skills.message */
const MESSAGE =
  'The README does not say how to load the agent skills of the package; tell readers to add `permissions: { "@scope/demo": { skills: true } }` to `pnpm-workspace.yaml`';

/** @hime5 y8-rules.test.agent-skills.manifest */
const MANIFEST = '{ "name": "@scope/demo", "files": ["dist", "skills"] }';

const messagesFor = Effect.fn(function* messagesFor(text: string, manifest: string) {
  const findings = yield* lintFiles(y8(), {
    files: {
      "package.json": manifest,
      "skills/demo/SKILL.md": "---\nname: demo\ndescription: Demonstrates.\n---\n\n# demo\n",
      "dist/demo/SKILL.md": "# demo\n",
      "README.md": `# @scope/demo\n\nDemo does one thing.\n\n${text}\n`,
    },
    settings: readme(),
  });
  return pipe(
    findings,
    Arr.filter(({ rule }) => rule === RULE),
    Arr.map(({ message }) => message),
  );
});

layer(nodeServices)("a README with the setting", (it) => {
  it.effect.each([
    {
      name: "a sentence",
      text: 'The package ships agent skills in `skills/`. Add `permissions: { "@scope/demo": { skills: true } }` to `pnpm-workspace.yaml`.',
    },
    {
      name: "a fenced block",
      text: '```yaml\npermissions:\n  "@scope/demo":\n    skills: true\n```',
    },
    {
      name: "a fenced block among other settings, in a list",
      text: '- Load the skills:\n\n  ```yaml\n  packages:\n    - libs/*\n  permissions:\n    fallow:\n      skills: true\n    "@scope/demo":\n      builds: true\n      skills: [demo]\n  ```',
    },
    {
      name: "an indented block",
      text: 'Load the skills:\n\n    permissions:\n      "@scope/demo":\n        skills:\n          - demo',
    },
    {
      name: "a code span over two lines",
      text: 'Add `permissions:\n{ "@scope/demo": { skills: true } }` to `pnpm-workspace.yaml`.',
    },
  ])("a README that shows the setting in $name says how to load the skills", ({ text }) =>
    Effect.gen(function* told() {
      const messages = yield* messagesFor(text, MANIFEST);

      expect(messages).toStrictEqual([]);
    }),
  );
});

layer(nodeServices)("a README without the setting", (it) => {
  it.effect.each([
    { name: "only links to the skills", text: "## Agent skills\n\n- [demo](skills/demo/SKILL.md)" },
    { name: "the word skill alone", text: "It takes little skill to load a file." },
    { name: "nothing about skills", text: "It reads a file." },
    {
      name: "the setting outside code",
      text: 'Add permissions: { "@scope/demo": { skills: true } } to the workspace.',
    },
    {
      name: "the setting of another package",
      text: 'Add `permissions: { "@scope/demo-rules": { skills: true } }`.',
    },
    {
      name: "a setting that keeps the skills out",
      text: 'Add `permissions: { "@scope/demo": { skills: false } }`.',
    },
    {
      name: "a list without names",
      text: 'Add `permissions: { "@scope/demo": { skills: [] } }`.',
    },
    {
      name: "a permission other than skills",
      text: 'Add `permissions: { "@scope/demo": { builds: true } }`.',
    },
    {
      name: "a commented setting",
      text: '```yaml\n# permissions: { "@scope/demo": { skills: true } }\n```',
    },
    {
      name: "code that is not YAML",
      text: '```ts\nconst a = { permissions: { "@scope/demo": { skills: true } } };\n```',
    },
  ])("a README with $name does not say how to load the skills", ({ text }) =>
    Effect.gen(function* untold() {
      const messages = yield* messagesFor(text, MANIFEST);

      expect(messages).toStrictEqual([MESSAGE]);
    }),
  );
});

layer(nodeServices)("which skills a package ships", (it) => {
  it.effect.each([
    { name: "without files", manifest: '{ "name": "@scope/demo" }', expected: [MESSAGE] },
    {
      name: "whose files hold the skills",
      manifest: '{ "name": "@scope/demo", "files": ["skills"] }',
      expected: [MESSAGE],
    },
    {
      name: "whose files leave the skills out",
      manifest: '{ "name": "@scope/demo", "files": ["dist"] }',
      expected: [],
    },
  ])("a package $name", ({ manifest, expected }) =>
    Effect.gen(function* shipped() {
      const messages = yield* messagesFor("It reads a file.", manifest);

      expect(messages).toStrictEqual(expected);
    }),
  );
});
