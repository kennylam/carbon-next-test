#!/usr/bin/env node
/**
 * Runs the skill's transforms on their fixtures and compares the output.
 *
 *   node codemods/test.mjs [--update] [name-prefix]
 *
 * Fixtures follow @carbon/upgrade: transforms/__testfixtures__/
 * <transform>[-<case>].input.tsx / .output.tsx, options in an optional
 * <transform>[-<case>].options.json. transforms/__tests__/*-test.js run the
 * same fixtures with jest's defineTest once the transforms are upstreamed.
 * A case without an .output file must leave its input unchanged (the
 * transform returns null).
 *
 * The skill's text transforms (Web Components markup and imports, Sass) use
 * the same scheme with .input.ts / .input.html / .input.scss fixtures.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadData } from '../scripts/lib/data.mjs';
import { runMarkupStep } from '../scripts/lib/markup-transforms.mjs';
import { runScssStep } from '../scripts/lib/scss-transforms.mjs';
import { ensureTools } from '../scripts/lib/tools.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { update: { type: 'boolean', default: false } },
});
const dir = path.join(import.meta.dirname, 'transforms');
const fixtures = path.join(dir, '__testfixtures__');
const tools = ensureTools(loadData().codemods);
const require = createRequire(path.join(tools.bin, '..', '..', 'package.json'));
const jscodeshift = require('jscodeshift');
const local = createRequire(import.meta.url);

const transforms = fs
  .readdirSync(dir)
  .filter((f) => /^v12-.*\.js$/.test(f) && f !== 'v12-utils.js')
  .map((f) => f.replace(/\.js$/, ''))
  .sort((a, b) => b.length - a.length);

let failed = 0;
let passed = 0;
for (const input of fs
  .readdirSync(fixtures)
  .filter((f) => f.endsWith('.input.tsx'))
  .sort()) {
  const fixture = input.replace(/\.input\.tsx$/, '');
  if (positionals[0] && !fixture.startsWith(positionals[0])) continue;
  const name = transforms.find(
    (t) => fixture === t || fixture.startsWith(`${t}-`)
  );
  if (!name) {
    console.error(`? ${fixture}: no transform`);
    failed += 1;
    continue;
  }
  const transform = local(path.join(dir, `${name}.js`));
  const optionsFile = path.join(fixtures, `${fixture}.options.json`);
  const options = fs.existsSync(optionsFile)
    ? JSON.parse(fs.readFileSync(optionsFile, 'utf8'))
    : {};
  const source = fs.readFileSync(path.join(fixtures, input), 'utf8');
  const j = jscodeshift.withParser(transform.parser ?? 'tsx');
  let out;
  try {
    out = transform(
      { path: input, source },
      { jscodeshift: j, j, stats: () => {}, report: () => {} },
      options
    );
  } catch (error) {
    console.error(`✗ ${fixture}: threw ${error.message}`);
    failed += 1;
    continue;
  }
  const outFile = path.join(fixtures, `${fixture}.output.tsx`);
  if (values.update) {
    if (out == null) fs.rmSync(outFile, { force: true });
    else fs.writeFileSync(outFile, out);
    console.log(`↻ ${fixture}`);
    continue;
  }
  const expected = fs.existsSync(outFile)
    ? fs.readFileSync(outFile, 'utf8')
    : null;
  if (
    (out ?? null) === expected ||
    (out != null && expected != null && out.trim() === expected.trim())
  ) {
    passed += 1;
    console.log(`✓ ${fixture}`);
  } else {
    failed += 1;
    console.error(
      `✗ ${fixture}: ${expected == null ? 'expected no change (null), got output' : out == null ? 'returned null, expected output' : 'output differs'}`
    );
  }
}
// The skill's text transforms (codemods.json source skill-markup / skill-scss):
// <transform>[-<case>].input.{ts,html,scss}, run through the same step runner
// apply.mjs uses, on a copy named like the input file (so .options.json keys
// per-file options by that name, e.g. "v12-wc-register.input.ts").
const textTransforms = loadData()
  .codemods.transforms.filter((t) =>
    ['skill-markup', 'skill-scss'].includes(t.source)
  )
  .sort((a, b) => b.name.length - a.name.length);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'v12-text-fixtures-'));
for (const input of fs
  .readdirSync(fixtures)
  .filter((f) => /\.input\.(ts|html|scss)$/.test(f))
  .sort()) {
  const [, fixture, ext] = /^(.+)\.input\.(\w+)$/.exec(input);
  if (positionals[0] && !fixture.startsWith(positionals[0])) continue;
  const t = textTransforms.find(
    (x) => fixture === x.name || fixture.startsWith(`${x.name}-`)
  );
  if (!t) {
    console.error(`? ${fixture}: no transform`);
    failed += 1;
    continue;
  }
  const optionsFile = path.join(fixtures, `${fixture}.options.json`);
  const options = fs.existsSync(optionsFile)
    ? JSON.parse(fs.readFileSync(optionsFile, 'utf8'))
    : undefined;
  const source = fs.readFileSync(path.join(fixtures, input), 'utf8');
  fs.writeFileSync(path.join(scratch, input), source);
  const step = { codemod: t.name, files: [input], options };
  const stats =
    t.source === 'skill-scss'
      ? runScssStep(scratch, step)
      : runMarkupStep(scratch, step);
  const result = fs.readFileSync(path.join(scratch, input), 'utf8');
  const out = result === source ? null : result;
  const outFile = path.join(fixtures, `${fixture}.output.${ext}`);
  if (stats.errors) {
    console.error(`✗ ${fixture}: threw`);
    failed += 1;
    continue;
  }
  if (values.update) {
    if (out == null) fs.rmSync(outFile, { force: true });
    else fs.writeFileSync(outFile, out);
    console.log(`↻ ${fixture}`);
    continue;
  }
  const expected = fs.existsSync(outFile)
    ? fs.readFileSync(outFile, 'utf8')
    : null;
  if (out === expected) {
    passed += 1;
    console.log(`✓ ${fixture}`);
  } else {
    failed += 1;
    console.error(
      `✗ ${fixture}: ${expected == null ? 'expected no change, got output' : out == null ? 'no change, expected output' : 'output differs'}`
    );
  }
}
fs.rmSync(scratch, { recursive: true, force: true });

if (!values.update) console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
