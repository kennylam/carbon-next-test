#!/usr/bin/env node
/**
 * Applies a dry run's codemods and dependency changes to an app in a
 * worktree. Agent rewrites, follow-ups and blocked items are not applied here.
 *
 *   node apply.mjs <app-dir-in-worktree> --plan <run>/plan.json
 *
 * Refuses to run on the directory the plan was made from (the user's
 * checkout) unless --in-place is given.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadData } from './lib/data.mjs';
import { ensureTools } from './lib/tools.mjs';
import { applyCodemods } from './plan.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    plan: { type: 'string' },
    'in-place': { type: 'boolean', default: false },
    'no-format': { type: 'boolean', default: false },
  },
});
if (!positionals[0] || !values.plan) {
  console.error(
    'Usage: apply.mjs <app-dir> --plan plan.json [--in-place] [--no-format]'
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
const tools = ensureTools(loadData().codemods);
// Format with the worktree's prettier if it has one installed.
const log = applyCodemods(dir, { ...plan, target: dir }, tools, {
  format: !values['no-format'],
});
console.log(JSON.stringify({ upgrade: tools.version, log }, null, 2));
