#!/usr/bin/env node
/**
 * Runs the skill's dry run (audit, plan, preview with the residual check) on
 * every generated example of a source and totals what it found. It looks for:
 * findings no transform handled (not-covered), blocked items, transforms that
 * errored or crashed, and the size of the change each example gets.
 *
 *   node migration/scripts/sweep-generated.mjs                      # carbon/react
 *   node migration/scripts/sweep-generated.mjs --source carbon/react --only <id> --jobs 8
 *
 * --build also applies each plan to a copy (apply.mjs, no remedies), installs
 * the migrated dependencies once (shared), and runs `vite build` on every
 * copy: an import v12 no longer exports fails the build.
 *
 * A full --build run (no --only) also records the result for commit:
 *   <id>/v12.patch  the source changes (package.json left out), only for
 *                   examples the migration changes; `git apply` in a v11/
 *                   generated from inputs.lock.json
 *   history/<version>.json `migration`: patch hashes, blocked, not-covered
 *                   and build failures, compared with the
 *                   previous release's entry
 *
 * Needs the examples written by generate-examples.mjs. Writes
 * reports/migration-sweep-<source>.json (per example and totals), keeps each
 * example's plan.json/report.md/preview.diff under --out (default: the OS temp
 * dir), and exits 1 if any dry run crashed or a transform reported errors.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { createHash } from 'node:crypto';
import {
  generatedRoot,
  mapLimit,
  migrationRoot,
  toJson,
  writeIfChanged,
} from './lib.mjs';

const run = promisify(execFile);
const PLAN = path.join(
  migrationRoot,
  'skills',
  'carbon-v12-migration',
  'scripts',
  'plan.mjs'
);

const { values } = parseArgs({
  options: {
    source: { type: 'string', default: 'carbon/react' },
    only: { type: 'string', multiple: true, default: [] },
    jobs: {
      type: 'string',
      default: String(Math.max(2, os.cpus().length - 2)),
    },
    out: { type: 'string' },
    build: { type: 'boolean', default: false },
    fresh: { type: 'boolean', default: false },
  },
});
const APPLY = path.join(path.dirname(PLAN), 'apply.mjs');
const key = values.source.replace('/', '__');
const outRoot =
  values.out ?? path.join(os.tmpdir(), 'carbon-migration-sweep', key);
const readJson = async (f) => JSON.parse(await fs.readFile(f, 'utf8'));

const root = path.join(generatedRoot, values.source);
const ids = [];
for (const id of (await fs.readdir(root)).sort()) {
  if (values.only.length && !values.only.includes(id)) continue;
  const stat = await fs.stat(path.join(root, id, 'v11')).catch(() => null);
  if (stat?.isDirectory()) ids.push(id);
}
if (!ids.length) {
  console.error(
    `No examples in ${root}. Run generate-examples.mjs --source ${values.source} first.`
  );
  process.exit(1);
}

/** Lines a patch adds or removes, outside package.json. */
function changedLines(diff) {
  let file = null;
  let n = 0;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) file = line.split(' b/')[1];
    else if (file !== 'package.json' && /^[+-](?![+-]{2} )/.test(line)) n++;
  }
  return n;
}

const buildInfo = {};
/** The preview diff without package.json (its versions live in history). */
function sourcePatch(diff) {
  return diff
    .split(/(?=^diff --git )/m)
    .filter((part) => !part.startsWith('diff --git a/package.json '))
    .join('');
}

let done = 0;
const results = await mapLimit(ids, Number(values.jobs), async (id) => {
  const out = path.join(outRoot, id);
  await fs.rm(out, { recursive: true, force: true });
  const started = Date.now();
  const result = { id };
  try {
    await run(
      process.execPath,
      [PLAN, path.join(root, id, 'v11'), '--out', out],
      {
        maxBuffer: 64 * 1024 * 1024,
      }
    );
    const plan = await readJson(path.join(out, 'plan.json'));
    const audit = await readJson(path.join(out, 'audit.json'));
    const diff = await fs
      .readFile(path.join(out, 'preview.diff'), 'utf8')
      .catch(() => '');
    const outcomes = {};
    for (const f of audit.findings)
      outcomes[f.outcome] = (outcomes[f.outcome] ?? 0) + 1;
    Object.assign(result, {
      ok: true,
      outcomes,
      codemods: plan.codemods.map((c) => c.codemod),
      codemodErrors: (plan.preview?.log ?? [])
        .filter((l) => l.errors)
        .map((l) => ({ codemod: l.codemod, errors: l.errors })),
      notCovered: plan.notCovered.map((f) => ({
        file: f.file,
        line: f.line,
        symbol: f.symbol,
        codemod: f.codemod ?? null,
        note: f.note,
      })),
      blocked: plan.blocked.map((f) => ({
        file: f.file,
        line: f.line,
        symbol: f.symbol,
        reason: f.reason,
      })),
      changedFiles: [...diff.matchAll(/^diff --git a\/(\S+) /gm)]
        .map((m) => m[1])
        .filter((f) => f !== 'package.json'),
      changedLines: changedLines(diff),
      patch: sourcePatch(diff),
    });
  } catch (error) {
    result.ok = false;
    result.error = `${error.stderr || error.stdout || error.message}`
      .trim()
      .slice(-1500);
  }
  result.ms = Date.now() - started;
  if (++done % 50 === 0 || done === ids.length)
    console.log(`${done}/${ids.length}`);
  return result;
});

if (values.build) await buildAll(results.filter((r) => r.ok));

/** Applies each plan to a copy and builds it against one shared v12 install. */
async function buildAll(rows) {
  const buildRoot = `${outRoot}-build`;
  const appOf = (id) => path.join(buildRoot, 'apps', id);
  const deps = {};
  let applied = 0;
  await mapLimit(rows, Number(values.jobs), async (r) => {
    const app = appOf(r.id);
    await fs.rm(app, { recursive: true, force: true });
    await fs.cp(path.join(root, r.id, 'v11'), app, {
      recursive: true,
      filter: (src) => !['node_modules', 'dist'].includes(path.basename(src)),
    });
    await run(process.execPath, [
      APPLY,
      app,
      '--plan',
      path.join(outRoot, r.id, 'plan.json'),
    ]);
    const pkg = await readJson(path.join(app, 'package.json'));
    for (const field of ['dependencies', 'devDependencies'])
      Object.assign(deps, pkg[field] ?? {});
    if (++applied % 100 === 0) console.log(`applied ${applied}/${rows.length}`);
  });

  const shared = path.join(buildRoot, 'shared');
  const manifestFile = path.join(shared, 'package.json');
  const current = await readJson(manifestFile).catch(() => null);
  const covered =
    current &&
    Object.entries(deps).every(([n, r]) => current.dependencies?.[n] === r);
  if (values.fresh || !covered) {
    await fs.rm(shared, { recursive: true, force: true });
    await fs.mkdir(shared, { recursive: true });
    await fs.writeFile(
      manifestFile,
      toJson({
        name: 'carbon-migration-sweep',
        private: true,
        type: 'module',
        dependencies: Object.fromEntries(Object.entries(deps).sort()),
      })
    );
    console.log(`installing ${Object.keys(deps).length} packages`);
    await run(
      'npm',
      ['install', '--no-audit', '--no-fund', '--loglevel=error'],
      {
        cwd: shared,
        maxBuffer: 64 * 1024 * 1024,
      }
    );
  }
  const versions = {};
  for (const name of Object.keys(deps).filter((n) => n.startsWith('@carbon/')))
    versions[name] = (
      await readJson(path.join(shared, 'node_modules', name, 'package.json'))
    ).version;
  buildInfo.versions = versions;

  let built = 0;
  await mapLimit(rows, Number(values.jobs), async (r) => {
    const app = appOf(r.id);
    await fs.symlink(
      path.join(shared, 'node_modules'),
      path.join(app, 'node_modules'),
      'dir'
    );
    try {
      await run(
        process.execPath,
        [
          path.join(shared, 'node_modules', 'vite', 'bin', 'vite.js'),
          'build',
          '--logLevel',
          'error',
        ],
        {
          cwd: app,
          maxBuffer: 64 * 1024 * 1024,
          env: { ...process.env, NODE_ENV: 'production' },
        }
      );
      r.build = 'pass';
      await fs.rm(app, { recursive: true, force: true });
    } catch (error) {
      const text =
        `${error.stderr || ''}${error.stdout || ''}` || error.message;
      r.build = {
        error: firstErrorLine(text),
        output: text.trim().slice(-1500),
        work: app,
      };
    }
    if (++built % 100 === 0) console.log(`built ${built}/${rows.length}`);
  });
}

function firstErrorLine(text) {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return (
    lines.find((l) => /error|not exported|could not resolve/i.test(l)) ??
    lines[0] ??
    'unknown'
  ).slice(0, 300);
}

const tally = (rows, keyOf) => {
  const m = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    const e = m.get(k) ?? { key: k, count: 0, examples: [] };
    e.count++;
    if (!e.examples.includes(r.id)) e.examples.push(r.id);
    m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
};
const ok = results.filter((r) => r.ok);
const flat = (field) =>
  ok.flatMap((r) => r[field].map((x) => ({ ...x, id: r.id })));
const outcomes = {};
for (const r of ok)
  for (const [k, v] of Object.entries(r.outcomes))
    outcomes[k] = (outcomes[k] ?? 0) + v;
const sizes = ok.map((r) => r.changedLines).sort((a, b) => a - b);
const summary = {
  source: values.source,
  examples: results.length,
  crashed: results.filter((r) => !r.ok).map((r) => r.id),
  outcomes,
  changed: ok.filter((r) => r.changedLines).length,
  changedLines: {
    total: sizes.reduce((a, b) => a + b, 0),
    median: sizes[Math.floor(sizes.length / 2)] ?? 0,
    max: sizes.at(-1) ?? 0,
  },
  codemods: tally(
    ok.flatMap((r) => r.codemods.map((c) => ({ id: r.id, c }))),
    (x) => x.c
  ).map(({ key, count }) => ({ codemod: key, examples: count })),
  codemodErrors: tally(flat('codemodErrors'), (x) => x.codemod),
  notCovered: tally(flat('notCovered'), (x) => x.symbol),
  blocked: tally(flat('blocked'), (x) => x.symbol),
  ...(values.build
    ? {
        build: {
          versions: buildInfo.versions,
          passed: ok.filter((r) => r.build === 'pass').length,
          failed: tally(
            ok.filter((r) => r.build && r.build !== 'pass'),
            (r) => r.build.error
          ),
        },
      }
    : {}),
};

// Only a full --build run is a complete record.
if (values.build && !values.only.length) await recordMigration(ok);

/** Writes <id>/v12.patch and the `migration` block of history/<version>.json. */
async function recordMigration(rows) {
  const lock = await readJson(path.join(root, 'inputs.lock.json')).catch(
    () => null
  );
  if (!lock) return;
  const sha = (text) =>
    createHash('sha256').update(text).digest('hex').slice(0, 16);
  const changed = {};
  const blocked = {};
  const notCovered = {};
  const buildFailed = {};
  for (const r of rows) {
    const file = path.join(root, r.id, 'v12.patch');
    if (r.patch) {
      changed[r.id] = sha(r.patch);
      await writeIfChanged(file, r.patch);
    } else await fs.rm(file, { force: true });
    if (r.blocked.length)
      blocked[r.id] = [...new Set(r.blocked.map((f) => f.symbol))];
    if (r.notCovered.length)
      notCovered[r.id] = [...new Set(r.notCovered.map((f) => f.symbol))];
    if (r.build && r.build !== 'pass') buildFailed[r.id] = r.build.error;
  }
  const historyPath = path.join(
    root,
    'history',
    `${lock.package.version}.json`
  );
  const history = (await readJson(historyPath).catch(() => null)) ?? {
    package: lock.package.name,
    version: lock.package.version,
    gitTag: lock.gitTag,
    previous: null,
  };
  const before = history.previous
    ? ((
        await readJson(
          path.join(root, 'history', `${history.previous}.json`)
        ).catch(() => null)
      )?.migration ?? null)
    : null;
  const keys = (o) => Object.keys(o ?? {});
  const compare = (now, then) => ({
    new: keys(now).filter((id) => !(id in (then ?? {}))),
    resolved: keys(then).filter((id) => !(id in now)),
  });
  history.migration = {
    examples: rows.length,
    v12: buildInfo.versions,
    changed,
    blocked,
    notCovered,
    buildFailed,
    ...(before
      ? {
          vsPrevious: {
            patchChanged: keys(changed).filter(
              (id) => before.changed?.[id] && before.changed[id] !== changed[id]
            ),
            patch: compare(changed, before.changed),
            notCovered: compare(notCovered, before.notCovered),
            buildFailed: compare(buildFailed, before.buildFailed),
          },
        }
      : {}),
  };
  await writeIfChanged(historyPath, toJson(history));
  console.log(
    `recorded: ${keys(changed).length} v12.patch files, ${path.relative(process.cwd(), historyPath)} migration`
  );
}

const reportFile = path.join(
  migrationRoot,
  '..',
  'reports',
  `migration-sweep-${key}.json`
);
await fs.mkdir(path.dirname(reportFile), { recursive: true });
await fs.writeFile(reportFile, toJson({ summary, results }));

const show = (title, rows) => {
  if (!rows.length) return;
  console.log(`\n${title}`);
  for (const r of rows.slice(0, 25))
    console.log(
      `  ${String(r.count).padStart(4)}  ${r.key}  (${r.examples.length} examples, e.g. ${r.examples[0]})`
    );
};
console.log(
  `\n${values.source}: ${results.length} examples, ${summary.crashed.length} crashed, ${summary.changed} changed (${summary.changedLines.total} lines; median ${summary.changedLines.median}, max ${summary.changedLines.max})`
);
console.log(`outcomes: ${JSON.stringify(outcomes)}`);
console.log(
  `codemods planned: ${summary.codemods.map((c) => `${c.codemod} ${c.examples}`).join(', ') || 'none'}`
);
show('Not covered (by symbol)', summary.notCovered);
show('Blocked (by symbol)', summary.blocked);
show('Codemod errors', summary.codemodErrors);
if (summary.build) {
  console.log(
    `\nv12 build (${Object.entries(summary.build.versions ?? {})
      .map(([n, v]) => `${n}@${v}`)
      .join(', ')}): ${summary.build.passed}/${ok.length} passed`
  );
  show('Build failures (by first error line)', summary.build.failed);
}
for (const id of summary.crashed)
  console.log(`\nCRASH ${id}\n${results.find((r) => r.id === id).error}`);
console.log(`\n-> ${path.relative(process.cwd(), reportFile)}`);
process.exit(
  summary.crashed.length ||
    summary.codemodErrors.length ||
    summary.build?.failed.length
    ? 1
    : 0
);
