# markdownlint fixtures

These come from markdownlint 0.42.2. `LICENSE` is its license (MIT).

- The `.md` files are markdownlint's `test/*.md` scenarios. `expected.json` holds, for each one, the errors in `test/markdownlint-test-scenarios.mjs.snapshot` as `[rule, line, detail, context, range]`.
- `lint-calls.json` holds every distinct call that markdownlint's own test suite makes to lint one document with the built-in rules only: the document, the config, whether inline config is on, and the errors markdownlint returned as `[rule, line, detail, context, range, severity]`. Calls that use custom rules are left out because y8 runs those through markdownlint itself. `unsupported` names options y8 does not have; those calls are not run. `lint-calls-known-failures.txt` lists the calls that do not match, with the reason.

- `fixes.json` holds what `applyFixes` of markdownlint does with each error that has a fix, one error at a time, for the scenarios and for the calls: `[rule, line, start, deleted length, inserted text]`, counted in UTF-16 units of the document without its byte order mark and with `\n` as its line break. The test applies all fixes of one rule and compares the document with what y8 makes of it. `fixes-known-differences.txt` lists each `<document> <rule>` where the two differ, under the reason.
- `added-findings.txt` lists the findings that y8 gives for the scenarios and the calls and markdownlint does not, with the reason.

`conformance.rs` checks all of them.

To record `lint-calls.json` again, in a markdownlint checkout of the new version run `npm install --ignore-scripts`, rename `lintContent` in `lib/markdownlint.mjs` to `lintContentOriginal`, add `import { appendFileSync as recordAppend } from "node:fs";` and append the wrapper below. Then run each test file with `MDL_TEST_FILE=<file name without .mjs> MDL_RECORD=/tmp/mdlrec/rec node --test test/<file>` and build the fixture with the Node program further below: `node build.mjs /tmp/mdlrec lint-calls.json`.

```js
function lintContent(ruleList, aliasToRuleNames, name, content, markdownItFactory, config, configParsers, frontMatterRe2, handleRuleFailures, noInlineConfig, synchronous, callback) {
  const record = process.env.MDL_RECORD;
  const wrapped = !record ? callback : (error, result) => {
    try {
      recordAppend(`${record}.${process.pid}`, JSON.stringify({
        test: process.env.MDL_TEST_FILE || "",
        name,
        content,
        config,
        noInlineConfig,
        custom: ruleList.length !== rules.length,
        frontMatter: frontMatterRe2 ? String(frontMatterRe2.toString()) : null,
        parsers: Boolean(configParsers),
        error: error ? String(error.message || error) : null,
        errors: result ? result.map((e) => [e.ruleNames[0], e.lineNumber, e.errorDetail, e.errorContext, e.errorRange, e.severity]) : null
      }) + "\n");
    } catch {}
    callback(error, result);
  };
  return lintContentOriginal(ruleList, aliasToRuleNames, name, content, markdownItFactory, config, configParsers, frontMatterRe2, handleRuleFailures, noInlineConfig, synchronous, wrapped);
}
```

```js
import fs from "node:fs";
import path from "node:path";
const [dir, out] = process.argv.slice(2);
const DEFAULT_FRONT_MATTER = /^\(\?m\)\(\(\^---/;
const seen = new Map();
for (const f of fs.readdirSync(dir).sort()) {
  for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
    if (!line) continue;
    const e = JSON.parse(line);
    if (e.custom || e.error) continue;
    const unsupported = [];
    if (e.parsers) unsupported.push("config parsers");
    if (e.frontMatter === null) unsupported.push("no front matter");
    else if (!DEFAULT_FRONT_MATTER.test(e.frontMatter)) unsupported.push("custom front matter");
    const key = JSON.stringify([e.content, e.config, e.noInlineConfig, unsupported]);
    if (seen.has(key)) continue;
    seen.set(key, { test: e.test, name: e.name, content: e.content, config: e.config ?? {}, inline: !e.noInlineConfig, unsupported, expect: e.errors });
  }
}
const counts = new Map();
const cases = [...seen.values()].map(({ test, ...rest }) => {
  const n = counts.get(test) ?? 0;
  counts.set(test, n + 1);
  return { id: `${test}#${n}`, ...rest };
});
const json = JSON.stringify(cases).replaceAll("\uFEFF", "\\uFEFF");
fs.writeFileSync(out, json + "\n");
console.log("cases", cases.length, "bytes", json.length, "unsupported", cases.filter((c) => c.unsupported.length).length);
```

To record `fixes.json` again, after the other two, run `node fixes.mjs <directory of the installed markdownlint> <this directory>` with this program:

```js
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const [lib, dir] = process.argv.slice(2);
const { lint } = await import(pathToFileURL(path.join(lib, "lib/exports-sync.mjs")));
const { applyFixes } = await import(pathToFileURL(path.join(lib, "lib/exports.mjs")));
const plain = (text) => text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
const edit = (before, after) => {
  let start = 0;
  while (start < Math.min(before.length, after.length) && before[start] === after[start]) start++;
  let tail = 0;
  while (tail < Math.min(before.length, after.length) - start && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  return [start, before.length - tail - start, after.slice(start, after.length - tail)];
};
const fixesOf = (content, config, inline) => {
  const text = plain(content);
  const { document } = lint({ strings: { document: text }, config, noInlineConfig: !inline });
  return document
    .filter((error) => error.fixInfo)
    .map((error) => [error.ruleNames[0], error.lineNumber, ...edit(text, plain(applyFixes(text, [error])))]);
};
const read = (name) => fs.readFileSync(path.join(dir, name), "utf8");
const files = Object.fromEntries(
  Object.keys(JSON.parse(read("expected.json"))).map((name) => [name, fixesOf(read(name), { default: true }, true)]),
);
const calls = Object.fromEntries(
  JSON.parse(read("lint-calls.json"))
    .filter(({ unsupported }) => unsupported.length === 0)
    .map(({ id, content, config, inline }) => [id, fixesOf(content, config, inline)])
    .filter(([, fixes]) => fixes.length > 0),
);
fs.writeFileSync(path.join(dir, "fixes.json"), `${JSON.stringify({ files, calls })}\n`);
const count = (all) => Object.values(all).flat().length;
console.log(count(files), count(calls));
```
