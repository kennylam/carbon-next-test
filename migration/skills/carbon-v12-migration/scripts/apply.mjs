#!/usr/bin/env node
/**
 * Applies a dry run's plan to an app in a worktree: every codemod, the
 * scripted remedies the user chose for blocked items, the @carbon/*
 * versions, and the app's Prettier on the changed files. Nothing is left for
 * an agent to rewrite.
 *
 *   node apply.mjs <app-dir-in-worktree> --plan <run>/plan.json \
 *     [--remedy '<file>:<symbol>=<remedy id>' ...] [--in-place] [--no-format]
 *
 * --remedy keys are the blocked items' `file:symbol` (as in report.md);
 * blocked items without a --remedy are left as they are. Remedies without a
 * script are listed under `manual` for the user.
 *
 * Refuses to run on the directory the plan was made from (the user's
 * checkout) unless --in-place is given.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadData } from './lib/data.mjs';
import { writeTasks } from './lib/tasks.mjs';
import { ensureTools } from './lib/tools.mjs';
import { applyCodemods, planRemedies } from './plan.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    plan: { type: 'string' },
    remedy: { type: 'string', multiple: true, default: [] },
    'in-place': { type: 'boolean', default: false },
    'no-format': { type: 'boolean', default: false },
  },
});
if (!positionals[0] || !values.plan) {
  console.error(
    "Usage: apply.mjs <app-dir> --plan plan.json [--remedy '<file>:<symbol>=<id>' ...] [--in-place] [--no-format]"
  );
  process.exit(1);
}
const dir = path.resolve(positionals[0]);
const plan = JSON.parse(fs.readFileSync(values.plan, 'utf8'));
if (dir === plan.target && !values['in-place']) {
  console.error(
    `${dir} is the checkout the plan was made from. Apply in a worktree, or pass --in-place.`
  );
  process.exit(1);
}

const choices = {};
for (const r of values.remedy) {
  const i = r.lastIndexOf('=');
  if (i < 1) {
    console.error(`Bad --remedy ${r}: expected '<file>:<symbol>=<id>'.`);
    process.exit(1);
  }
  choices[r.slice(0, i)] = r.slice(i + 1);
}

const data = loadData();
const remedies = planRemedies(plan.blocked, choices, data.codemods);
if (remedies.unknown.length) {
  console.error(
    `Unknown blocked item or remedy: ${remedies.unknown.map((u) => `${u.key}=${u.remedy}`).join(', ')}. Use the file:symbol and remedy ids from plan.json blocked[].`
  );
  process.exit(1);
}

const tools = ensureTools(data.codemods);
const log = applyCodemods(dir, { ...plan, source: plan.target }, tools, {
  format: !values['no-format'],
  remedies: remedies.steps,
});
const chosen = new Set(Object.keys(choices));

// What the scripts couldn't do, as a skill for the agent: <run>/tasks/SKILL.md.
// update-tests.mjs regenerates it once scripted test fixes have run.
const runDir = path.dirname(path.resolve(values.plan));
fs.writeFileSync(
  path.join(runDir, 'apply.json'),
  `${JSON.stringify({ app: dir, choices, manual: remedies.manual }, null, 2)}\n`
);
const { tasks } = writeTasks(runDir, plan, {
  app: dir,
  manual: remedies.manual,
});

console.log(
  JSON.stringify(
    {
      tasks: {
        count: tasks.length,
        skill: path.join(runDir, 'tasks', 'SKILL.md'),
      },
      upgrade: tools.version,
      log,
      manual: remedies.manual.map((f) => ({
        file: f.file,
        line: f.line,
        symbol: f.symbol,
        remedy: f.chosen.text,
      })),
      leftAsIs: plan.blocked
        .filter((f) => !chosen.has(`${f.file}:${f.symbol}`))
        .map((f) => `${f.file}:${f.symbol}`),
      notCovered: plan.notCovered.map((f) => `${f.file}:${f.symbol}`),
    },
    null,
    2
  )
);
