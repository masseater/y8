import { SKILL_FILE } from "@r_masseater/glossary";
import { baseName, join } from "@r_masseater/quinvaro";
import { defineRule, descendants, tag } from "@r_masseater/y8";
import { Array as Arr, Option, Schema, pipe } from "effect";
import { parse } from "yaml";

import type { PackageManifest, Rule, RuleContext } from "#/y8-types.ts";

import { nameOf, publishedManifest } from "./published-manifest.ts";
import { shippedBy } from "./shipped-files.ts";

const isSkillFile = (path: string): boolean => baseName(path) === SKILL_FILE;

const shipsSkills = (context: RuleContext, manifest: PackageManifest): boolean => {
  const shipped = shippedBy(context, manifest);
  const isShipped = (file: string): boolean => Option.isNone(shipped) || shipped.value(file);
  return pipe(
    context.filesUnder(join(manifest.directory)("skills")),
    Arr.some((file) => isSkillFile(file) && isShipped(file)),
  );
};

/** @hime5 y8-rules.readme.loaded-skills */
const LoadedSkills = Schema.Struct({
  skills: Schema.Union([Schema.Literal(true), Schema.NonEmptyArray(Schema.NonEmptyString)]),
});

const codesIn = (context: RuleContext): readonly string[] =>
  pipe(
    descendants(context.root),
    Arr.flatMap((node) => {
      if (node.type === tag().codeBlock) {
        return [pipe(node.children, Arr.map(context.textOf), Arr.join(""))];
      }
      if (node.type === tag().code) {
        return [node.data.value];
      }
      return [];
    }),
  );

const yamlOf = Option.liftThrowable((code: string): unknown => parse(code, { logLevel: "error" }));

const loadsSkillsOf = (name: string): ((settings: unknown) => boolean) =>
  Schema.is(Schema.Struct({ permissions: Schema.Struct({ [name]: LoadedSkills }) }));

/** @hime5 y8-rules.readme.agent-skills */
export const readmeAgentSkills: Rule = defineRule({
  meta: {
    description:
      "A package that ships agent skills shows in its README the setting that loads them",
    readsOtherFiles: true,
  },
  create: (context) => ({
    document: (): void => {
      const untold = pipe(
        publishedManifest(context),
        Option.filter((manifest) => shipsSkills(context, manifest)),
        Option.flatMap(nameOf),
        Option.filter((name) =>
          pipe(
            codesIn(context),
            Arr.every((code) => !Option.exists(yamlOf(code), loadsSkillsOf(name))),
          ),
        ),
      );
      for (const name of Option.toArray(untold)) {
        context.report({
          message: `The README does not say how to load the agent skills of the package; tell readers to add \`permissions: { "${name}": { skills: true } }\` to \`pnpm-workspace.yaml\``,
        });
      }
    },
  }),
});
