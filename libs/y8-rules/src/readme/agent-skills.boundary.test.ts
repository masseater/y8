import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import type { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { testRepository } from "@r_masseater/vpa-lintframe/testing";
import { y8 } from "@r_masseater/y8";
import { Array as Arr, Effect, ManagedRuntime, pipe } from "effect";
import { afterAll, expect, test } from "vite-plus/test";

import { readme } from "./index.ts";

/** @hime5 y8-rules.test.agent-skills.services */
const services = ManagedRuntime.make(nodeServices);

afterAll(() => services.dispose());

/** @hime5 y8-rules.test.agent-skills.rule */
const RULE = "readme/agent-skills";

/** @hime5 y8-rules.test.agent-skills.message */
const MESSAGE =
  'The README does not say how to load the agent skills of the package; tell readers to add `permissions: { "@scope/demo": { skills: true } }` to `pnpm-workspace.yaml`';

const messagesFor = (
  text: string,
): Effect.Effect<
  readonly string[],
  Effect.Error<ReturnType<typeof lintFiles>>,
  Effect.Services<ReturnType<typeof lintFiles>>
> =>
  Effect.gen(function* found() {
    const { lint } = yield* testRepository(y8(), {
      "package.json": `{ "name": "@scope/demo", "files": ["dist", "skills"] }`,
      "skills/demo/SKILL.md": "---\nname: demo\ndescription: Demonstrates.\n---\n\n# demo\n",
      "README.md": `# @scope/demo\n\nDemo does one thing.\n\n${text}\n`,
    });
    const findings = yield* lint(readme());
    return pipe(
      findings,
      Arr.filter(({ rule }) => rule === RULE),
      Arr.map(({ message }) => message),
    );
  }).pipe(Effect.scoped);

test.each([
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
    const messages = yield* messagesFor(text);

    expect(messages).toStrictEqual([]);
  }).pipe(services.runPromise),
);

test.each([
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
    const messages = yield* messagesFor(text);

    expect(messages).toStrictEqual([MESSAGE]);
  }).pipe(services.runPromise),
);
