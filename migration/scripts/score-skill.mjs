#!/usr/bin/env node
/**
 * Scores the migration skill's dry run against each scenario's expected.json.
 * The dry run includes the preview: every transform runs on a copy, and a
 * finding a transform didn't handle comes back as not-covered, so it fails
 * the scenario. --audit-only skips the preview (faster, no npm access).
 *
 *   node migration/scripts/score-skill.mjs                 # scenarios in the skill's scope
 *   node migration/scripts/score-skill.mjs --only carbon/react/overflow-menu
 *   node migration/scripts/score-skill.mjs --all           # every scenario, in scope or not
 *
 * A finding matches when file, symbol and outcome match, and the codemod too
 * when expected.json names one. A test gap matches on file and breaks (and
 * the test name, and the fix — snapshot, class-map or task — when
 * expected.json gives them). Missing expected entries fail
 * the scenario; extras are warnings, except in clean-control, where they fail.
 * The format is checked too: a blocked finding without `reason`, or a finding
 * without `v12Doc` where the skill's finding has one, fails; a `v12Doc` that
 * differs from the skill's is a warning.
 * Writes reports/migration-skill-score.json and exits 1 on any failure.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { audit } from '../skills/carbon-v12-migration/scripts/audit.mjs';
import { checkData } from '../skills/carbon-v12-migration/scripts/check-data.mjs';
import { dryRun } from '../skills/carbon-v12-migration/scripts/plan.mjs';
import { listExamples, migrationRoot, scenariosRoot, toJson } from './lib.mjs';

// What the skill covers so far. Widen as phases land.
const IN_SCOPE = [
  'carbon/react/',
  'carbon/styles/',
  'carbon/web-components/',
  'ibm-products/react/',
];

const { values } = parseArgs({
  options: {
    only: { type: 'string', multiple: true, default: [] },
    all: { type: 'boolean', default: false },
    'audit-only': { type: 'boolean', default: false },
  },
});

const findingKey = (f) => `${f.file}\0${f.symbol}\0${f.outcome}`;
const show = (f) =>
  `${f.file} ${f.symbol} ${f.outcome}${f.codemod ? ` (${f.codemod})` : ''}`;
const showGap = (g) =>
  `${g.file} breaks=${g.breaks}${g.test ? ` "${g.test}"` : ''}${g.fix ? ` fix=${typeof g.fix === 'string' ? g.fix : g.fix.kind}` : ''}`;

const scenarios = (await listExamples(scenariosRoot))
  .map((dir) => path.relative(scenariosRoot, dir).split(path.sep).join('/'))
  .filter((rel) =>
    values.only.length
      ? values.only.includes(rel)
      : values.all || IN_SCOPE.some((p) => rel.startsWith(p))
  );

const dataProblems = checkData();
if (dataProblems.length) {
  for (const p of dataProblems) console.error(`data: ${p}`);
  process.exit(1);
}

const results = [];
for (const rel of scenarios) {
  const dir = path.join(scenariosRoot, rel);
  const expected = JSON.parse(
    await fs.readFile(path.join(dir, 'expected.json'), 'utf8')
  );
  const actual = values['audit-only']
    ? await audit(path.join(dir, 'v11'))
    : (await dryRun(path.join(dir, 'v11'))).result;
  const strict = rel.endsWith('/clean-control');

  const failures = [];
  const warnings = [];

  const got = new Map(actual.findings.map((f) => [findingKey(f), f]));
  const matched = new Set();
  for (const e of expected.findings) {
    const a = got.get(findingKey(e));
    if (!a) failures.push(`missing finding: ${show(e)}`);
    else {
      matched.add(findingKey(e));
      // Format: blocked needs a reason; v12Doc wherever the skill has one.
      if (e.outcome === 'blocked' && !e.reason)
        failures.push(`blocked finding without reason: ${show(e)}`);
      if (a.v12Doc && !e.v12Doc)
        failures.push(
          `missing v12Doc for ${e.symbol} (the skill gives ${JSON.stringify(a.v12Doc)})`
        );
      else if (
        a.v12Doc &&
        JSON.stringify([e.v12Doc].flat()) !== JSON.stringify([a.v12Doc].flat())
      )
        warnings.push(
          `v12Doc for ${e.symbol} differs from the skill's: ${JSON.stringify(a.v12Doc)}`
        );
      if (e.codemod && a.codemod !== e.codemod)
        failures.push(
          `wrong codemod for ${e.symbol}: ${a.codemod ?? 'none'} (expected ${e.codemod})`
        );
      if (
        e.codemodOptions &&
        JSON.stringify(a.codemodOptions) !== JSON.stringify(e.codemodOptions)
      )
        failures.push(
          `wrong codemod options for ${e.symbol}: ${JSON.stringify(a.codemodOptions)}`
        );
    }
  }
  for (const [key, a] of got)
    if (!matched.has(key))
      (strict ? failures : warnings).push(`extra finding: ${show(a)}`);

  const gapMatches = (e, a) =>
    e.file === a.file &&
    e.breaks === a.breaks &&
    (!e.test || e.test === a.test) &&
    // fix: "snapshot" | "class-map" | "task" (no scripted fix)
    (!e.fix || e.fix === (a.fix?.kind ?? 'task'));
  const usedGaps = new Set();
  for (const e of expected.testGaps ?? []) {
    const i = actual.testGaps.findIndex(
      (a, idx) => !usedGaps.has(idx) && gapMatches(e, a)
    );
    if (i === -1) failures.push(`missing test gap: ${showGap(e)}`);
    else usedGaps.add(i);
  }
  actual.testGaps.forEach((a, i) => {
    if (!usedGaps.has(i))
      (strict ? failures : warnings).push(`extra test gap: ${showGap(a)}`);
  });

  const expectedTotal =
    expected.findings.length + (expected.testGaps?.length ?? 0);
  const found = matched.size + usedGaps.size;
  results.push({
    scenario: rel,
    pass: failures.length === 0,
    recall: expectedTotal ? +(found / expectedTotal).toFixed(3) : 1,
    expected: expectedTotal,
    found,
    failures,
    warnings,
  });
}

const width = Math.max(...results.map((r) => r.scenario.length), 8);
console.log(`${'scenario'.padEnd(width)}  result  found  warnings`);
for (const r of results) {
  console.log(
    `${r.scenario.padEnd(width)}  ${r.pass ? 'pass' : 'FAIL'}    ${`${r.found}/${r.expected}`.padEnd(5)}  ${r.warnings.length}`
  );
  for (const f of r.failures) console.log(`  ✗ ${f}`);
  for (const w of r.warnings) console.log(`  ! ${w}`);
}
const report = path.join(
  migrationRoot,
  '..',
  'reports',
  'migration-skill-score.json'
);
await fs.mkdir(path.dirname(report), { recursive: true });
await fs.writeFile(
  report,
  toJson({ scope: values.all ? 'all' : IN_SCOPE, results })
);
console.log(
  `\n${results.filter((r) => r.pass).length}/${results.length} pass -> ${path.relative(process.cwd(), report)}`
);
process.exitCode = results.every((r) => r.pass) ? 0 : 1;
