#!/usr/bin/env node
/**
 * The migration's definition of done. Audits the migrated app again, in the
 * plan's scope, and accounts for every v12 finding still there:
 *
 *   retained    a blocked item the user left as is, or a "keep" remedy: stays
 *               on purpose, with its reason
 *   open task   a task in tasks/SKILL.md not done yet
 *   unaccounted anything else: a transform or a task's edit left it, or the
 *               migration introduced it. This is a migration error.
 *
 *   node check-done.mjs <app-dir-in-worktree> --plan <run>/plan.json [--strict] [--json]
 *
 * Reads plan.json, apply.json and tasks/tasks.json from the plan's run
 * directory. Exits 1 when anything is unaccounted; with --strict, also while
 * a task is open. No-change findings are information, not work, and are not
 * counted. Test tasks are checked by the app's own tests, not here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { audit } from './audit.mjs';

const key = (f) => `${f.file}:${f.symbol}`;

export async function checkDone(app, planFile) {
  const runDir = path.dirname(path.resolve(planFile));
  const read = (...p) => {
    const file = path.join(runDir, ...p);
    return fs.existsSync(file)
      ? JSON.parse(fs.readFileSync(file, 'utf8'))
      : null;
  };
  const plan = read('plan.json');
  const applied = read('apply.json');
  if (!applied)
    throw new Error(`${runDir} has no apply.json: run apply.mjs first.`);
  const tasks = read('tasks', 'tasks.json') ?? [];

  const chosen = new Map(Object.entries(applied.choices ?? {}));
  const blocked = new Map(plan.blocked.map((f) => [key(f), f]));
  const taskFor = new Map(
    tasks
      .map((t, i) => [t, i + 1])
      .filter(([t]) => t.kind === 'blocked' || t.kind === 'not-covered')
      .map(([t, n]) => [
        `${t.where.replace(/:\d+$/, '')}:${t.symbol}`,
        { ...t, n },
      ])
  );

  const after = await audit(app, {
    components: plan.scope === 'all' ? undefined : plan.scope,
    paths: plan.paths ?? undefined,
  });
  const remaining = after.findings.filter(
    (f) => f.outcome !== 'no-change' && !f.persists
  );

  const retained = [];
  const open = [];
  const unaccounted = [];
  for (const f of remaining) {
    const k = key(f);
    const b = blocked.get(k);
    const choice = chosen.get(k);
    const remedy = b?.remedies?.find(
      (r) => typeof r === 'object' && r.id === choice
    );
    const task = taskFor.get(k);
    if (b && !choice)
      retained.push({
        key: k,
        why: `left as is by choice. ${b.reason ?? ''}`.trim(),
      });
    else if (remedy?.noop)
      retained.push({ key: k, why: `remedy "${remedy.id}": ${remedy.text}` });
    else if (task) open.push({ key: k, task: `${task.n}. ${task.title}` });
    else
      unaccounted.push({
        key: k,
        line: f.line,
        outcome: f.outcome,
        why: b
          ? `the chosen remedy "${choice}" didn't remove it`
          : 'not in the plan, or a transform or task left it',
      });
  }
  const testTasks = tasks.filter(
    (t) => t.kind === 'test' || t.kind === 'test-env'
  );
  return {
    app,
    complete: !unaccounted.length && !open.length,
    retained,
    open,
    unaccounted,
    testTasks: testTasks.length,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      plan: { type: 'string' },
      strict: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
    },
  });
  if (!positionals[0] || !values.plan) {
    console.error(
      'Usage: check-done.mjs <app-dir> --plan <run>/plan.json [--strict] [--json]'
    );
    process.exit(1);
  }
  const r = await checkDone(path.resolve(positionals[0]), values.plan);
  if (values.json) console.log(JSON.stringify(r, null, 2));
  else {
    for (const x of r.unaccounted)
      console.log(
        `✗ unaccounted  ${x.key} (line ${x.line}, ${x.outcome}): ${x.why}`
      );
    for (const x of r.open)
      console.log(`… open task    ${x.key}: task ${x.task}`);
    for (const x of r.retained)
      console.log(`= retained     ${x.key}: ${x.why}`);
    console.log(
      r.unaccounted.length
        ? `${r.unaccounted.length} unaccounted: a migration error to report, not to patch.`
        : r.open.length
          ? `Accounted for; ${r.open.length} task(s) still open.`
          : `Done: every finding in scope is migrated or retained with a reason.${r.testTasks ? ` Test tasks (${r.testTasks}) are checked by the app's tests.` : ''}`
    );
  }
  process.exit(
    r.unaccounted.length || (values.strict && r.open.length) ? 1 : 0
  );
}
