#!/usr/bin/env node
/**
 * Runs the migration end to end on each scenario and records what it
 * produced: the dry run, apply (with the remedies expected.json chooses),
 * a v12 install, the scripted test fixes, then build and tests.
 *
 *   node migration/scripts/run-scenario.mjs                    # scenarios in scope
 *   node migration/scripts/run-scenario.mjs --only carbon/react/overflow-menu
 *   node migration/scripts/run-scenario.mjs --check            # compare with the committed output
 *   node migration/scripts/run-scenario.mjs --fresh            # reinstall the shared v12 dependencies
 *
 * Writes beside each scenario's v11/:
 *   v12.patch    what the migration changed (git diff against v11/). @carbon/*
 *                versions are written as their dist-tag (v12-alpha, v12-beta),
 *                so a new prerelease doesn't change the patch by itself.
 *   result.json  exact versions, step results, failing tests and the task each
 *                maps to, tasks, not-covered findings, the done check
 *                (check-done.mjs: nothing in scope unaccounted), the
 *                expected.json checks.
 *
 * Each run also checks that `git apply` of the patch on a clean v11/ copy
 * reproduces the migrated tree. --check writes nothing and exits 1 when the
 * patch or result differs from the committed one, or a check fails.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { dryRun } from '../skills/carbon-v12-migration/scripts/plan.mjs';
import { listExamples, migrationRoot, scenariosRoot, toJson } from './lib.mjs';

const IN_SCOPE = [
  'carbon/react/',
  'carbon/styles/',
  'carbon/web-components/',
  'ibm-products/react/',
];
const SKILL = path.join(
  migrationRoot,
  'skills',
  'carbon-v12-migration',
  'scripts'
);
const IGNORE = ['node_modules', 'dist', '.git', '*.tsbuildinfo'];

const { values } = parseArgs({
  options: {
    only: { type: 'string', multiple: true, default: [] },
    check: { type: 'boolean', default: false },
    fresh: { type: 'boolean', default: false },
    keep: { type: 'boolean', default: false },
    work: { type: 'string' },
  },
});
const workRoot =
  values.work ?? path.join(os.tmpdir(), 'carbon-migration-verify', 'v12');

function sh(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    ...options,
  });
  if (r.error) throw r.error;
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}
function must(cmd, args, options) {
  const r = sh(cmd, args, options);
  if (!r.ok) throw new Error(`${cmd} ${args.join(' ')}\n${r.out}`);
  return r.out;
}
const git = (cwd, ...args) => must('git', args, { cwd });
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

function copyClean(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, {
    recursive: true,
    filter: (src) =>
      !['node_modules', 'dist'].includes(path.basename(src)) &&
      !src.endsWith('.tsbuildinfo'),
  });
}

/** A git index of the tree as it is now, so `git diff` shows later edits. */
function snapshotTree(dir) {
  git(dir, 'init', '-q');
  fs.writeFileSync(
    path.join(dir, '.git', 'info', 'exclude'),
    IGNORE.join('\n')
  );
  git(dir, 'add', '-A');
}
function diffTree(dir) {
  git(dir, 'add', '-A', '-N');
  return git(
    dir,
    '-c',
    'core.quotePath=false',
    'diff',
    '--binary',
    '--no-color',
    '--no-ext-diff',
    '--src-prefix=a/',
    '--dst-prefix=b/'
  );
}

/** One install per source of the migrated package.json files' dependencies. */
function sharedV12Install(key, manifests) {
  const dir = path.join(workRoot, key.replace('/', '__'), 'shared');
  const deps = {};
  for (const pkg of manifests)
    for (const field of ['dependencies', 'devDependencies'])
      Object.assign(deps, pkg[field] ?? {});
  const manifest = toJson({
    name: 'carbon-migration-v12',
    private: true,
    type: 'module',
    dependencies: Object.fromEntries(Object.entries(deps).sort()),
  });
  const file = path.join(dir, 'package.json');
  const current = fs.existsSync(file) ? readJson(file).dependencies : null;
  // Reuse an install that already has every dependency at the same range.
  const covered =
    current && Object.entries(deps).every(([n, r]) => current[n] === r);
  if (values.fresh || !covered) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, manifest);
    console.log(`${key}: installing ${Object.keys(deps).length} packages`);
    must(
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
      }
    );
  }
  return dir;
}
function installedVersion(shared, name) {
  const f = path.join(shared, 'node_modules', name, 'package.json');
  return fs.existsSync(f) ? readJson(f).version : null;
}

function filesMatching(dir, glob) {
  return fs
    .globSync(glob, { cwd: dir })
    .filter((f) => fs.statSync(path.join(dir, f)).isFile());
}
function contentChecks(app, expected) {
  const out = [];
  for (const [kind, want] of [
    ['mustContain', true],
    ['mustNotContain', false],
  ])
    for (const c of expected[kind] ?? []) {
      const re = new RegExp(c.pattern);
      const hits = filesMatching(app, c.files).filter((f) =>
        re.test(fs.readFileSync(path.join(app, f), 'utf8'))
      );
      out.push({
        kind,
        pattern: c.pattern,
        files: c.files,
        ok: want ? hits.length > 0 : hits.length === 0,
        ...(want || !hits.length ? {} : { found: hits }),
      });
    }
  return out;
}

/** Phase 1: dry run, apply, scripted test fixes before install. */
function migrate(rel, work) {
  const src = path.join(scenariosRoot, rel, 'v11');
  const expected = readJson(path.join(scenariosRoot, rel, 'expected.json'));
  const app = path.join(work, 'app');
  const run = path.join(work, 'run');
  fs.rmSync(work, { recursive: true, force: true });
  copyClean(src, app);
  snapshotTree(app);
  return { rel, src, expected, app, run };
}

async function plan(s) {
  const { plan } = await dryRun(s.src, { outDir: s.run });
  s.plan = plan;
  const remedies = Object.entries(s.expected.apply?.remedies ?? {}).flatMap(
    ([key, id]) => ['--remedy', `${key}=${id}`]
  );
  s.applyOut = JSON.parse(
    must('node', [
      path.join(SKILL, 'apply.mjs'),
      s.app,
      '--plan',
      path.join(s.run, 'plan.json'),
      ...remedies,
    ])
  );
  return s;
}

function finish(s, shared) {
  const { app, run, plan } = s;
  fs.symlinkSync(
    path.join(shared, 'node_modules'),
    path.join(app, 'node_modules'),
    'dir'
  );
  const updateTests = JSON.parse(
    must('node', [
      path.join(SKILL, 'update-tests.mjs'),
      app,
      '--plan',
      path.join(run, 'plan.json'),
      '--class-map',
      '--snapshots',
      '--test-env',
    ])
  );
  const env = { ...process.env, CI: 'true' };
  const build = sh('npm', ['run', '--silent', 'build'], { cwd: app, env });
  let tests = null;
  const pkg = readJson(path.join(app, 'package.json'));
  if (pkg.scripts?.test) {
    const report = path.join(run, 'vitest.json');
    const r = sh(
      path.join(app, 'node_modules', '.bin', 'vitest'),
      ['run', '--reporter=json', `--outputFile=${report}`],
      { cwd: app, env }
    );
    const json = fs.existsSync(report) ? readJson(report) : null;
    tests = {
      ok: r.ok,
      total: json?.numTotalTests ?? null,
      failed: (json?.testResults ?? []).flatMap((file) =>
        file.assertionResults
          .filter((a) => a.status === 'failed')
          .map((a) => ({
            file: path.relative(app, file.name),
            test: a.title,
          }))
      ),
      ...(json ? {} : { output: r.out.slice(-2000) }),
    };
  }
  const content = contentChecks(app, s.expected);

  // The patch: @carbon/* pinned versions back to their dist-tag.
  const versions = {};
  const pkgFile = path.join(app, 'package.json');
  for (const d of plan.dependencies) {
    if (d.keep) continue;
    versions[d.name] = {
      tag: d.tag,
      planned: d.to,
      installed: installedVersion(shared, d.name),
    };
    pkg[d.field][d.name] = d.tag;
  }
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
  fs.rmSync(path.join(app, 'node_modules'));
  const patch = diffTree(app);

  // Reproducible: the patch on a clean v11/ copy gives the same tree.
  const replay = path.join(path.dirname(app), 'replay');
  copyClean(s.src, replay);
  const applied = sh('git', ['apply', '--check', '--whitespace=nowarn', '-'], {
    cwd: replay,
    input: patch,
  });
  let reproduces = false;
  if (applied.ok) {
    must('git', ['apply', '--whitespace=nowarn', '-'], {
      cwd: replay,
      input: patch,
    });
    reproduces = sh('diff', [
      '-r',
      ...IGNORE.flatMap((x) => ['-x', x]),
      replay,
      app,
    ]).ok;
  }

  const tasks = readJson(path.join(run, 'tasks', 'tasks.json'));
  const taskFor = (f) =>
    tasks.find(
      (t) =>
        t.kind === 'test' &&
        t.files.includes(f.file) &&
        t.title === `Test “${f.test}”`
    );
  const failed = (tests?.failed ?? []).map((f) => ({
    ...f,
    task: taskFor(f) ? taskFor(f).title : null,
  }));
  // The skill's definition of done: nothing in scope unaccounted for.
  const doneRun = spawnSync(
    'node',
    [
      path.join(SKILL, 'check-done.mjs'),
      app,
      '--plan',
      path.join(run, 'plan.json'),
      '--json',
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  const done =
    doneRun.status === 0 || doneRun.status === 1
      ? JSON.parse(doneRun.stdout)
      : null;
  const want = s.expected.verify ?? {};
  const checks = {
    done: !!done && done.unaccounted.length === 0,
    build: want.build ? build.ok : null,
    test:
      want.test === true
        ? !!tests?.ok
        : want.test === 'after-test-updates'
          ? !!tests && tests.total > 0 && failed.every((f) => f.task)
          : null,
    content: content.every((c) => c.ok),
    patchApplies: applied.ok,
    reproduces,
    onlyDependencyChanges: want.onlyDependencyChanges
      ? /^diff --git a\/package\.json b\/package\.json$/m.test(patch) &&
        (patch.match(/^diff --git /gm) ?? []).length === 1
      : null,
    snapshotsUnchanged: want.snapshotsUnchanged
      ? !/^diff --git .*\.snap$/m.test(patch)
      : null,
  };
  const result = {
    scenario: s.rel,
    ok: Object.values(checks).every((v) => v !== false),
    checks,
    patch: {
      sha256: createHash('sha256').update(patch).digest('hex'),
      files: [...patch.matchAll(/^diff --git a\/(\S+) b\//gm)].map((m) => m[1]),
    },
    versions,
    remedies: s.expected.apply?.remedies ?? {},
    notCovered: plan.notCovered.map((f) => `${f.file}:${f.symbol}`),
    scriptedTestFixes: {
      classMap: updateTests.classMap.map((x) => ({
        test: x.test,
        ok: x.ok,
        classes: x.classes,
      })),
      snapshots: updateTests.snapshots.map((x) => ({ test: x.test, ok: x.ok })),
      testEnv: updateTests.testEnv.map((x) => ({
        kind: x.kind,
        ok: x.ok,
        ...(x.why ? { why: x.why } : {}),
      })),
    },
    tasks: tasks.map((t) => ({ kind: t.kind, title: t.title, where: t.where })),
    done: done
      ? {
          retained: done.retained.map((x) => x.key),
          open: done.open.map((x) => x.key),
          unaccounted: done.unaccounted.map((x) => `${x.key}: ${x.why}`),
        }
      : { error: `${doneRun.stdout}${doneRun.stderr}`.slice(-2000) },
    build: build.ok ? 'pass' : { fail: build.out.slice(-2000) },
    tests: tests && {
      total: tests.total,
      failed,
      ...(tests.output ? { output: tests.output } : {}),
    },
    content,
  };
  return { result, patch };
}

const all = (await listExamples(scenariosRoot))
  .map((dir) => path.relative(scenariosRoot, dir).split(path.sep).join('/'))
  .filter((rel) =>
    fs.existsSync(path.join(scenariosRoot, rel, 'expected.json'))
  )
  .filter((rel) =>
    values.only.length
      ? values.only.includes(rel)
      : IN_SCOPE.some((p) => rel.startsWith(p))
  );

const bySource = Map.groupBy(all, (rel) =>
  rel.split('/').slice(0, 2).join('/')
);
let failures = 0;
for (const [key, rels] of bySource) {
  const runs = [];
  for (const rel of rels) {
    const work = path.join(
      workRoot,
      key.replace('/', '__'),
      'runs',
      path.basename(rel)
    );
    console.log(`${rel}: dry run + apply`);
    runs.push(await plan(migrate(rel, work)));
  }
  const shared = sharedV12Install(
    key,
    runs.map((s) => readJson(path.join(s.app, 'package.json')))
  );
  for (const s of runs) {
    console.log(`${s.rel}: install, test fixes, build, test`);
    const { result, patch } = finish(s, shared);
    const dir = path.join(scenariosRoot, s.rel);
    const outputs = [
      ['v12.patch', patch],
      ['result.json', toJson(result)],
    ];
    // A new prerelease alone (result.versions) is not a difference.
    const comparable = (name, text) =>
      name === 'result.json'
        ? toJson({ ...JSON.parse(text), versions: null })
        : text;
    const differs = outputs
      .filter(([name, text]) => {
        const f = path.join(dir, name);
        return (
          !fs.existsSync(f) ||
          comparable(name, fs.readFileSync(f, 'utf8')) !==
            comparable(name, text)
        );
      })
      .map(([name]) => name);
    if (values.check) {
      fs.mkdirSync(path.join(s.run, 'out'), { recursive: true });
      for (const [name, text] of outputs)
        fs.writeFileSync(path.join(s.run, 'out', name), text);
    } else
      for (const [name, text] of outputs)
        fs.writeFileSync(path.join(dir, name), text);
    const bad = Object.entries(result.checks)
      .filter(([, v]) => v === false)
      .map(([k]) => k);
    if (bad.length || (values.check && differs.length)) failures++;
    console.log(
      `  ${bad.length ? `FAIL ${bad.join(', ')}` : 'ok'}${values.check && differs.length ? `; differs from committed: ${differs.join(', ')} (new output in ${path.join(s.run, 'out')})` : ''}`
    );
    if (!values.keep && !bad.length && !(values.check && differs.length))
      fs.rmSync(path.dirname(s.app), { recursive: true, force: true });
    else console.log(`  work: ${path.dirname(s.app)}`);
  }
}
process.exit(failures ? 1 : 0);
