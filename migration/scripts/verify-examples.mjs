#!/usr/bin/env node
/**
 * Checks that v11 examples install and build as written, and that
 * scenarios also pass their own tests.
 *
 *   node migration/scripts/verify-examples.mjs                       # one story per component, every source
 *   node migration/scripts/verify-examples.mjs --all                 # every story
 *   node migration/scripts/verify-examples.mjs --source carbon/react --only components-button--default
 *   node migration/scripts/verify-examples.mjs --fresh               # reinstall the shared dependencies
 *   node migration/scripts/verify-examples.mjs --scenarios           # scenarios: `npm run build` + `npm test`
 *   node migration/scripts/verify-examples.mjs --scenarios --write-snapshots   # copy new test snapshots back
 *
 * Examples are never built in place: inside the repo, Node would resolve the
 * root node_modules (the v12 release under test) and Yarn 4 refuses nested
 * projects. Instead each source gets one shared `npm install` of the union of
 * its examples' dependencies (all `latest`) in the OS temp directory, and each
 * example is copied next to it and built with `vite build`.
 *
 * Writes reports/migration-v11-build.json (gitignored) and exits non-zero when
 * any example fails.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseArgs } from 'node:util';
import {
  generatedRoot,
  mapLimit,
  scenariosRoot,
  migrationRoot,
  toJson,
  writeIfChanged,
} from './lib.mjs';

const run = promisify(execFile);

const { values } = parseArgs({
  options: {
    source: { type: 'string', multiple: true },
    only: { type: 'string', multiple: true },
    all: { type: 'boolean', default: false },
    fresh: { type: 'boolean', default: false },
    scenarios: { type: 'boolean', default: false },
    'write-snapshots': { type: 'boolean', default: false },
    concurrency: {
      type: 'string',
      default: String(Math.max(2, os.cpus().length / 2)),
    },
  },
});

const workRoot = path.join(
  os.tmpdir(),
  'carbon-migration-verify',
  values.scenarios ? 'scenarios' : 'generated'
);
const examplesRoot = values.scenarios ? scenariosRoot : generatedRoot;
const sources = values.source ?? (await listSources());
const report = { generatedAt: new Date().toISOString(), sources: {} };
let failures = 0;

for (const key of sources) {
  const examples = await selectExamples(key);
  const shared = await sharedInstall(key, examples);
  console.log(
    `${key}: building ${examples.length} examples against ${Object.entries(
      shared.versions
    )
      .map(([n, v]) => `${n}@${v}`)
      .join(', ')}`
  );
  const results = await mapLimit(
    examples,
    Number(values.concurrency),
    (example) => build(key, example, shared.dir)
  );
  const failed = results.filter((result) => !result.ok);
  failures += failed.length;
  report.sources[key] = {
    versions: shared.versions,
    built: results.length,
    failed: failed.length,
    results,
  };
  console.log(
    `${key}: ${results.length - failed.length}/${results.length} ${values.scenarios ? 'built and tested' : 'built'}`
  );
  for (const result of results.filter((r) => r.wroteSnapshots?.length)) {
    console.log(
      `  wrote snapshots for ${result.id}: ${result.wroteSnapshots.join(', ')}`
    );
  }
  for (const result of failed) {
    console.error(
      `  FAIL ${result.id}\n    ${result.error.split('\n').slice(0, 6).join('\n    ')}`
    );
  }
  // Scenarios are committed in full; only generated sources keep a history.
  if (!values.only && !values.scenarios) {
    await recordBuild(key, results, shared.versions);
  }
}

const reportPath = path.join(
  migrationRoot,
  '..',
  'reports',
  values.scenarios ? 'migration-v11-scenarios.json' : 'migration-v11-build.json'
);
await fs.mkdir(path.dirname(reportPath), { recursive: true });
await fs.writeFile(reportPath, toJson(report));
console.log(`Report: ${path.relative(process.cwd(), reportPath)}`);
process.exitCode = failures ? 1 : 0;

async function listSources() {
  const dirs = async (dir) =>
    (await fs.readdir(dir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  const keys = [];
  for (const ecosystem of await dirs(examplesRoot)) {
    for (const framework of await dirs(path.join(examplesRoot, ecosystem))) {
      keys.push(`${ecosystem}/${framework}`);
    }
  }
  return keys.sort();
}

/** Every example, or the first story of each component title. */
async function selectExamples(key) {
  const dir = path.join(examplesRoot, key);
  const examples = [];
  for (const id of (await fs.readdir(dir)).sort()) {
    const metaPath = path.join(
      dir,
      id,
      values.scenarios ? 'scenario.json' : 'example.json'
    );
    let meta;
    try {
      meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
    } catch {
      continue;
    }
    if (values.only && !values.only.includes(id)) continue;
    examples.push({ id, dir: path.join(dir, id), meta });
  }
  if (values.all || values.only || values.scenarios) {
    return examples;
  }
  const byTitle = new Map();
  for (const example of examples) {
    const current = byTitle.get(example.meta.title);
    // Prefer a "Default" story as the component's representative.
    if (
      !current ||
      (example.meta.name === 'Default' && current.meta.name !== 'Default')
    ) {
      byTitle.set(example.meta.title, example);
    }
  }
  return [...byTitle.values()];
}

async function sharedInstall(key, examples) {
  const dir = path.join(workRoot, key.replace('/', '__'), 'shared');
  const deps = {};
  // The union over every example in the source, not just the selection, so
  // the install is reused across --only/--all runs.
  const allDir = path.join(examplesRoot, key);
  for (const id of await fs.readdir(allDir)) {
    const pkgPath = path.join(allDir, id, 'v11', 'package.json');
    let pkg;
    try {
      pkg = JSON.parse(await fs.readFile(pkgPath, 'utf8'));
    } catch {
      continue;
    }
    for (const field of ['dependencies', 'devDependencies']) {
      for (const [name, range] of Object.entries(pkg[field] ?? {})) {
        deps[name] = range;
      }
    }
  }
  const manifest = toJson({
    name: 'carbon-migration-verify',
    private: true,
    type: 'module',
    dependencies: deps,
  });
  const manifestPath = path.join(dir, 'package.json');
  const current = await fs.readFile(manifestPath, 'utf8').catch(() => null);
  if (values.fresh || current !== manifest) {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(manifestPath, manifest);
    console.log(
      `${key}: installing ${Object.keys(deps).length} packages in ${dir}`
    );
    await run(
      'npm',
      [
        'install',
        '--no-audit',
        '--no-fund',
        '--loglevel=error',
        '--legacy-peer-deps',
      ],
      {
        cwd: dir,
        maxBuffer: 64 * 1024 * 1024,
      }
    );
  }
  const versions = {};
  for (const name of Object.keys(deps).filter((name) =>
    name.startsWith('@carbon/')
  )) {
    const pkg = JSON.parse(
      await fs.readFile(
        path.join(dir, 'node_modules', name, 'package.json'),
        'utf8'
      )
    );
    versions[name] = pkg.version;
  }
  return { dir, versions };
}

async function build(key, example, sharedDir) {
  const work = path.join(
    workRoot,
    key.replace('/', '__'),
    'builds',
    example.id
  );
  await fs.rm(work, { recursive: true, force: true });
  await fs.cp(path.join(example.dir, 'v11'), work, { recursive: true });
  await fs.symlink(
    path.join(sharedDir, 'node_modules'),
    path.join(work, 'node_modules'),
    'dir'
  );
  const started = Date.now();
  if (values.scenarios) {
    return buildAndTestScenario(example, work, started);
  }
  try {
    await run(
      process.execPath,
      [
        path.join(sharedDir, 'node_modules', 'vite', 'bin', 'vite.js'),
        'build',
        '--logLevel',
        'error',
      ],
      {
        cwd: work,
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, NODE_ENV: 'production' },
      }
    );
    await fs.rm(work, { recursive: true, force: true });
    return { id: example.id, ok: true, ms: Date.now() - started };
  } catch (error) {
    return {
      id: example.id,
      ok: false,
      ms: Date.now() - started,
      error: (error.stderr || error.stdout || error.message).toString().trim(),
      work,
    };
  }
}

/** Scenarios run their own scripts: `build` (tsc + vite) and `test` if any. */
async function buildAndTestScenario(example, work, started) {
  const pkg = JSON.parse(
    await fs.readFile(path.join(work, 'package.json'), 'utf8')
  );
  const steps = ['build', ...(pkg.scripts?.test ? ['test'] : [])];
  const options = {
    cwd: work,
    maxBuffer: 64 * 1024 * 1024,
    // CI makes Vitest fail on missing snapshots instead of writing them.
    env: { ...process.env, CI: values['write-snapshots'] ? '' : 'true' },
  };
  const result = { id: example.id, ok: true, steps: {} };
  for (const step of steps) {
    try {
      await run('npm', ['run', '--silent', step], options);
      result.steps[step] = 'pass';
    } catch (error) {
      result.steps[step] = 'fail';
      result.ok = false;
      result.error =
        `${step}: ${(error.stdout || '') + (error.stderr || error.message)}`.trim();
      result.work = work;
      break;
    }
  }
  if (result.ok && values['write-snapshots']) {
    result.wroteSnapshots = await copySnapshotsBack(
      work,
      path.join(example.dir, 'v11')
    );
  }
  result.ms = Date.now() - started;
  if (result.ok) await fs.rm(work, { recursive: true, force: true });
  return result;
}

async function copySnapshotsBack(work, target) {
  const written = [];
  async function walk(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && entry.name === '__snapshots__') {
        const rel = path.relative(work, full);
        await fs.cp(full, path.join(target, rel), { recursive: true });
        written.push(rel);
      } else if (entry.isDirectory()) {
        await walk(full);
      }
    }
  }
  await walk(work);
  return written;
}

/**
 * Adds build results to the source's history entry for the current release
 * (history/<version>.json), compared with the previous release's entry:
 * `new` failures, `persisting` ones, and `resolved` ones (failed before, built
 * now). Only examples checked in this run can count as resolved.
 */
async function recordBuild(key, results, versions) {
  const dir = path.join(generatedRoot, key);
  const readJson = async (file) =>
    JSON.parse(await fs.readFile(file, 'utf8').catch(() => 'null'));
  const lock = await readJson(path.join(dir, 'inputs.lock.json'));
  if (!lock) return;
  const historyPath = path.join(dir, 'history', `${lock.package.version}.json`);
  const history = (await readJson(historyPath)) ?? {
    package: lock.package.name,
    version: lock.package.version,
    gitTag: lock.gitTag,
    previous: null,
  };
  const previousFailed = history.previous
    ? ((await readJson(path.join(dir, 'history', `${history.previous}.json`)))
        ?.build?.failed ?? {})
    : {};

  const failed = {};
  for (const result of results.filter((result) => !result.ok)) {
    failed[result.id] = firstErrorLine(result.error);
  }
  const passed = new Set(results.filter((r) => r.ok).map((r) => r.id));
  history.build = {
    scope: values.all ? 'all' : 'one-per-component',
    checked: results.length,
    versions,
    failed,
    new: Object.keys(failed)
      .filter((id) => !(id in previousFailed))
      .sort(),
    persisting: Object.keys(failed)
      .filter((id) => id in previousFailed)
      .sort(),
    resolved: Object.keys(previousFailed)
      .filter((id) => passed.has(id))
      .sort(),
  };
  await writeIfChanged(historyPath, toJson(history));
}

function firstErrorLine(error) {
  const lines = error
    .split('\n')
    .map((line) => line.replaceAll(workRoot, '').trim())
    .filter(Boolean);
  const line =
    lines.find(
      (l) =>
        /error/i.test(l) &&
        !/^(error during build|✗ Build failed|Build failed with)/i.test(l)
    ) ?? lines[0];
  return line.slice(0, 300);
}
