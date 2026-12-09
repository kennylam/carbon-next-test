#!/usr/bin/env node
/**
 * Scripted fixes for tests the migration is expected to break, limited to
 * the tests the plan lists (testGaps with breaks: true and a `fix`):
 *
 *   --class-map  rewrite v11 class names with a verified one-to-one v12
 *                rename (data/test-class-map.json), inside that test only
 *   --snapshots  re-record that test's snapshots only (runner -u -t <name>);
 *                run after installing v12
 *   --element-internals
 *                add the ElementInternals stub to the test setup file when
 *                the plan lists it (plan.testEnvFixes: jsdom + v12 Web
 *                Components form controls)
 *
 *   node update-tests.mjs <app-dir-in-worktree> --plan <run>/plan.json [--class-map] [--snapshots]
 *
 * Tests without a scripted fix are left to the tasks in tasks/SKILL.md.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { applyClassMap, loadData, testClassMap } from './lib/data.mjs';
import { loadTypeScript, scanJs } from './lib/js.mjs';
import { writeTasks } from './lib/tasks.mjs';
import { applyTestEnvFix } from './lib/test-env.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    plan: { type: 'string' },
    'class-map': { type: 'boolean', default: false },
    snapshots: { type: 'boolean', default: false },
    'element-internals': { type: 'boolean', default: false },
    'in-place': { type: 'boolean', default: false },
  },
});
if (!positionals[0] || !values.plan) {
  console.error(
    'Usage: update-tests.mjs <app-dir> --plan plan.json [--class-map] [--snapshots] [--element-internals]'
  );
  process.exit(1);
}
const dir = path.resolve(positionals[0]);
const plan = JSON.parse(fs.readFileSync(values.plan, 'utf8'));
if (dir === plan.target && !values['in-place']) {
  console.error(
    `${dir} is the checkout the plan was made from. Run in the worktree, or pass --in-place.`
  );
  process.exit(1);
}

const breaking = plan.testGaps.filter((g) => g.breaks);
const out = { classMap: [], snapshots: [], testEnv: [], remaining: [] };

if (values['element-internals'])
  for (const fix of plan.testEnvFixes ?? [])
    out.testEnv.push(applyTestEnvFix(dir, fix));

if (values['class-map']) {
  loadTypeScript(dir);
  const map = testClassMap(loadData(), plan.prefix ?? 'cds');
  for (const g of breaking.filter((g) => g.fix?.kind === 'class-map')) {
    const file = path.join(dir, g.file);
    const code = fs.readFileSync(file, 'utf8');
    const block = scanJs(g.file, code).tests.find((t) => t.name === g.test);
    const at = block ? code.indexOf(block.text) : -1;
    if (at === -1) {
      out.classMap.push({
        file: g.file,
        test: g.test,
        ok: false,
        why: 'test not found',
      });
      continue;
    }
    const { text, used } = applyClassMap(block.text, map);
    fs.writeFileSync(
      file,
      code.slice(0, at) + text + code.slice(at + block.text.length)
    );
    out.classMap.push({
      file: g.file,
      test: g.test,
      ok: true,
      classes: used.map((c) => `${c.from} → ${c.to}`),
    });
  }
}

if (values.snapshots) {
  const runner = plan.tests?.runners?.find(
    (r) => r === 'vitest' || r === 'jest'
  );
  const bin = runner && path.join(dir, 'node_modules', '.bin', runner);
  for (const g of breaking.filter((g) => g.fix?.kind === 'snapshot')) {
    if (!bin || !fs.existsSync(bin)) {
      out.snapshots.push({
        file: g.file,
        test: g.test,
        ok: false,
        why: `no vitest/jest in ${dir}/node_modules; install first`,
      });
      continue;
    }
    const pattern = `^${g.test.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
    const args =
      runner === 'vitest'
        ? ['run', g.file, '-t', pattern, '-u']
        : [g.file, '-t', pattern, '-u', '--ci=false'];
    const r = spawnSync(bin, args, { cwd: dir, encoding: 'utf8' });
    out.snapshots.push({
      file: g.file,
      test: g.test,
      ok: r.status === 0,
      ...(r.status === 0
        ? {}
        : { output: `${r.stdout}${r.stderr}`.slice(-2000) }),
    });
  }
}

const done = new Set(
  [...out.classMap, ...out.snapshots]
    .filter((x) => x.ok)
    .map((x) => `${x.file}\0${x.test}`)
);
out.remaining = breaking
  .filter((g) => !done.has(`${g.file}\0${g.test}`))
  .map((g) => ({ file: g.file, test: g.test, fix: g.fix?.kind ?? 'task' }));
// Regenerate the agent's tasks without the tests fixed here.
const runDir = path.dirname(path.resolve(values.plan));
const applied = path.join(runDir, 'apply.json');
if (fs.existsSync(applied)) {
  const { manual } = JSON.parse(fs.readFileSync(applied, 'utf8'));
  const { tasks } = writeTasks(runDir, plan, {
    app: dir,
    manual,
    testsUpdated: done,
    envFixed: new Set(out.testEnv.filter((x) => x.ok).map((x) => x.kind)),
  });
  out.tasks = {
    count: tasks.length,
    skill: path.join(runDir, 'tasks', 'SKILL.md'),
  };
}
console.log(JSON.stringify(out, null, 2));
