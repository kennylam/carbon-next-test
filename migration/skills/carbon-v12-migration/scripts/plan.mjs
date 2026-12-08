#!/usr/bin/env node
/**
 * Dry run: audits a v11 app and writes the migration plan, a report and a
 * preview diff. Changes nothing in the app.
 *
 *   node plan.mjs <app-dir> [--components Button,OverflowMenu] [--out dir] [--no-preview]
 *
 * Writes to --out (default: <tmp>/carbon-v12-migration/runs/<app>-<time>/):
 *   audit.json    findings and test gaps (audit.mjs)
 *   plan.json     dependency changes, codemod steps, agent tasks, blocked items
 *   report.md     the dry-run report to show the user
 *   preview.diff  codemods + dependency changes applied to a temp copy
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { audit } from './audit.mjs';
import { loadData } from './lib/data.mjs';
import { distTag, ensureTools, runCodemod } from './lib/tools.mjs';
import { renderReport } from './lib/report.mjs';

const COPY_SKIP = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
]);

/** v12 version for each @carbon/* dependency: v12-beta, else v12-alpha. */
export function planDependencies(root) {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8')
  );
  const changes = [];
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    for (const [name, range] of Object.entries(pkg[field] ?? {})) {
      if (!name.startsWith('@carbon/')) continue;
      const tag = distTag(name, 'v12-beta')
        ? 'v12-beta'
        : distTag(name, 'v12-alpha')
          ? 'v12-alpha'
          : null;
      const to = tag ? distTag(name, tag) : null;
      changes.push(
        to
          ? { field, name, from: range, to, tag }
          : {
              field,
              name,
              from: range,
              to: range,
              keep: true,
              note: 'No v12 release; stays on v11.',
            }
      );
    }
  }
  return changes;
}

/** Codemod steps in data/codemods.json order, each on the files that need it. */
export function planCodemods(findings, codemods) {
  const steps = [];
  for (const t of codemods.transforms) {
    const hits = findings.filter((f) => f.codemod === t.name);
    if (!hits.length) continue;
    const options =
      hits.find((f) => f.codemodOptions)?.codemodOptions ?? t.options;
    steps.push({
      codemod: t.name,
      run: t.run,
      ...(options ? { options } : {}),
      files: [...new Set(hits.map((f) => f.file))].sort(),
      findings: hits.map((f) => f.symbol),
      ...(t.followUp ? { followUp: t.followUp } : {}),
      ...(t.reason ? { reason: t.reason } : {}),
      verified: t.verified,
    });
  }
  return steps;
}

export function buildPlan(result, data, dependencies) {
  const by = (o) => result.findings.filter((f) => f.outcome === o);
  return {
    target: result.target,
    scope: result.scope,
    v12: data.codemods.tag,
    dependencies,
    codemods: planCodemods(result.findings, data.codemods).filter((s) => s.run),
    agent: [...by('codemod-partial'), ...by('agent-rewrite')],
    blocked: by('blocked'),
    review: by('no-change'),
    testGaps: result.testGaps,
    tests: result.tests,
  };
}

/** Applies the plan's codemods and dependency changes to `dir` in place. */
export function applyCodemods(dir, plan, tools, { format = true } = {}) {
  const data = loadData();
  const log = [];
  for (const step of plan.codemods) {
    const stats = runCodemod(tools, dir, step, data.codemods.parser);
    log.push({ codemod: step.codemod, files: step.files, ...stats });
  }
  const pkgFile = path.join(dir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  for (const d of plan.dependencies) if (!d.keep) pkg[d.field][d.name] = d.to;
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);

  const prettier = path.join(plan.target, 'node_modules', '.bin', 'prettier');
  const changed = [...new Set(plan.codemods.flatMap((s) => s.files))];
  if (format && changed.length && fs.existsSync(prettier)) {
    execFileSync(prettier, ['--write', ...changed], {
      cwd: dir,
      stdio: 'ignore',
    });
    log.push({ formatted: changed });
  }
  return log;
}

function preview(plan, outDir) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'carbon-v12-preview-'));
  const copy = (to) =>
    fs.cpSync(plan.target, to, {
      recursive: true,
      filter: (src) => !COPY_SKIP.has(path.basename(src)),
    });
  copy(path.join(work, 'v11'));
  copy(path.join(work, 'v12'));
  const tools = ensureTools(loadData().codemods);
  const log = applyCodemods(path.join(work, 'v12'), plan, tools);
  for (const side of ['v11', 'v12'])
    fs.rmSync(path.join(work, side, 'node_modules'), {
      recursive: true,
      force: true,
    });
  let diff = '';
  try {
    execFileSync('git', ['diff', '--no-index', '--no-color', 'v11', 'v12'], {
      cwd: work,
      encoding: 'utf8',
    });
  } catch (error) {
    if (error.status !== 1) throw error;
    diff = error.stdout
      .replaceAll(' a/v11/', ' a/')
      .replaceAll(' b/v12/', ' b/');
  }
  fs.writeFileSync(path.join(outDir, 'preview.diff'), diff);
  fs.rmSync(work, { recursive: true, force: true });
  return { upgrade: tools.version, log };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      components: { type: 'string' },
      out: { type: 'string' },
      'no-preview': { type: 'boolean', default: false },
    },
  });
  if (!positionals[0]) {
    console.error(
      'Usage: plan.mjs <app-dir> [--components A,B] [--out dir] [--no-preview]'
    );
    process.exit(1);
  }
  const target = path.resolve(positionals[0]);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const outDir = path.resolve(
    values.out ??
      path.join(
        os.tmpdir(),
        'carbon-v12-migration',
        'runs',
        `${path.basename(target)}-${stamp}`
      )
  );
  fs.mkdirSync(outDir, { recursive: true });

  const data = loadData();
  const result = await audit(target, {
    components: values.components
      ?.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  });
  const plan = buildPlan(result, data, planDependencies(target));
  if (
    !values['no-preview'] &&
    (plan.codemods.length || plan.dependencies.length)
  )
    plan.preview = preview(plan, outDir);

  const write = (name, value) =>
    fs.writeFileSync(
      path.join(outDir, name),
      typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`
    );
  write('audit.json', result);
  write('plan.json', plan);
  write('report.md', renderReport(plan, { outDir }));
  console.log(path.join(outDir, 'report.md'));
}
