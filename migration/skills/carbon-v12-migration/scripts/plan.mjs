#!/usr/bin/env node
/**
 * Dry run: audits a v11 app and writes the migration plan, a report and a
 * preview diff. Changes nothing in the app.
 *
 *   node plan.mjs <app-dir> [--components Button,OverflowMenu] [--paths src/billing,src/shared] [--target latest|data] [--out dir] [--no-preview]
 *
 * --target latest (default) installs the newest v12 (v12-beta, else
 * v12-alpha); --target data installs the exact versions the skill's data was
 * generated against. plan.json `dataVersions.mismatches` lists where the two
 * differ.
 *
 * Writes to --out (default: <tmp>/carbon-v12-migration/runs/<app>-<time>/):
 *   audit.json    findings and test gaps (audit.mjs)
 *   plan.json     dependency changes, codemod steps, blocked items (with their
 *                 remedies), not-covered items, changes to review
 *   report.md     the dry-run report to show the user
 *   preview.diff  codemods + dependency changes applied to a temp copy
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { audit } from './audit.mjs';
import { builtFor, loadData } from './lib/data.mjs';
import { distTag, ensureTools, runCodemod } from './lib/tools.mjs';
import { renderReport } from './lib/report.mjs';

const COPY_SKIP = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
]);

/**
 * v12 version for each @carbon/* dependency: v12-beta, else v12-alpha. With
 * target 'data', the exact version data/versions.json was generated against
 * (the dist-tag for packages the data doesn't list).
 */
export function planDependencies(root, { target = 'latest' } = {}) {
  const { versions } = loadData();
  const pinned = target === 'data' ? versions.v12 : {};
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8')
  );
  const changes = [];
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    for (const [name, range] of Object.entries(pkg[field] ?? {})) {
      if (!name.startsWith('@carbon/')) continue;
      if (pinned[name]) {
        changes.push({
          field,
          name,
          from: range,
          to: pinned[name],
          tag: versions.v12Tag,
          pinned: 'data',
        });
        continue;
      }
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

/**
 * Compares the v12 versions the plan installs with the ones the skill's data
 * describes (data/versions.json, stamped in SKILL.md as metadata.built-for).
 * A mismatch means v12 has moved since the data was generated: the audit may
 * miss a change in the newer release, so the report says so.
 */
export function checkDataVersions(dependencies, versions) {
  const mismatches = dependencies
    .filter(
      (d) => !d.keep && versions.v12[d.name] && d.to !== versions.v12[d.name]
    )
    .map((d) => ({ name: d.name, target: d.to, data: versions.v12[d.name] }));
  return { builtFor: builtFor(versions), mismatches };
}

/** Codemod steps in data/codemods.json order, each on the files that need it. */
export function planCodemods(findings, codemods) {
  const steps = [];
  for (const t of codemods.transforms) {
    if (t.remedyOnly) continue;
    const hits = findings.filter(
      (f) => f.outcome === 'codemod' && f.codemod === t.name
    );
    if (!hits.length) continue;
    let options =
      hits.find((f) => f.codemodOptions)?.codemodOptions ?? t.options;
    let files = [
      ...new Set(hits.flatMap((f) => [f.file, ...(f.codemodAlsoIn ?? [])])),
    ].sort();
    // Barrel imports go where the audit says (an HTML file's module script).
    if (t.name === 'v12-wc-register') {
      const imports = {};
      for (const f of hits)
        (imports[f.registerIn] ??= []).includes(f.barrel) ||
          imports[f.registerIn].push(f.barrel);
      options = { imports };
      files = Object.keys(imports).sort();
    }
    steps.push({
      codemod: t.name,
      source: t.source,
      run: t.run,
      ...(options ? { options } : {}),
      files,
      findings: hits.map((f) => f.symbol),
      ...(t.reason ? { reason: t.reason } : {}),
      verified: t.verified,
    });
  }
  return steps;
}

/** Key a user's remedy choice refers to: `<file>:<symbol>`. */
export const findingKey = (f) => `${f.file}:${f.symbol}`;

/**
 * Scripted remedy steps for the user's choices ({ "<file>:<symbol>":
 * "<remedy id>" }). One step per transform and file, so a choice in one file
 * never applies to another. Returns { steps, manual, unknown }.
 */
export function planRemedies(blocked, choices, codemods) {
  const byName = new Map(codemods.transforms.map((t) => [t.name, t]));
  const grouped = new Map(); // codemod\0file -> step
  const manual = [];
  const unknown = [];
  for (const [key, id] of Object.entries(choices)) {
    const f = blocked.find((b) => findingKey(b) === key);
    const remedy = f?.remedies?.find(
      (r) => typeof r === 'object' && r.id === id
    );
    if (!f || !remedy) {
      unknown.push({ key, remedy: id });
      continue;
    }
    if (!remedy.codemod) {
      manual.push({ ...f, chosen: remedy });
      continue;
    }
    const gk = `${remedy.codemod}\0${f.file}`;
    const t = byName.get(remedy.codemod);
    const step = grouped.get(gk) ?? {
      codemod: remedy.codemod,
      source: t.source,
      files: [f.file],
      options: {},
      findings: [],
    };
    step.findings.push(f.symbol);
    for (const [k, v] of Object.entries(remedy.options ?? {}))
      step.options[k] = step.options[k] ? `${step.options[k]},${v}` : v;
    if (remedy.codemod === 'v12-scss-remove-override')
      step.options.lines = {
        [f.file]: [
          ...(step.options.lines?.[f.file] ?? []),
          ...(f.declLines ?? [f.line]),
        ],
      };
    grouped.set(gk, step);
  }
  return { steps: [...grouped.values()], manual, unknown };
}

export function buildPlan(result, data, dependencies) {
  const by = (o) => result.findings.filter((f) => f.outcome === o);
  return {
    target: result.target,
    scope: result.scope,
    paths: result.paths,
    prefix: result.prefix,
    v12: data.codemods.tag,
    dependencies,
    dataVersions: checkDataVersions(dependencies, data.versions),
    codemods: planCodemods(result.findings, data.codemods).filter((s) => s.run),
    blocked: by('blocked'),
    notCovered: by('not-covered'),
    review: by('no-change'),
    testGaps: result.testGaps,
    testEnvFixes: result.testEnvFixes ?? [],
    tests: result.tests,
  };
}

/**
 * Applies the plan's codemods, chosen remedies (`remedies`: steps from
 * planRemedies) and dependency changes to `dir` in place.
 */
export function applyCodemods(
  dir,
  plan,
  tools,
  { format = true, remedies = [] } = {}
) {
  const data = loadData();
  const log = [];
  for (const step of [...plan.codemods, ...remedies]) {
    const stats = runCodemod(tools, dir, step, data.codemods.parser);
    log.push({ codemod: step.codemod, files: step.files, ...stats });
  }
  const pkgFile = path.join(dir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  for (const d of plan.dependencies) if (!d.keep) pkg[d.field][d.name] = d.to;
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);

  // The worktree has no node_modules yet: fall back to the checkout's
  // Prettier (it still reads the worktree's config).
  const prettier = [dir, plan.source ?? plan.target]
    .map((d) => path.join(d, 'node_modules', '.bin', 'prettier'))
    .find((p) => fs.existsSync(p));
  const changed = [
    ...new Set([...plan.codemods, ...remedies].flatMap((s) => s.files)),
  ];
  if (format && changed.length && prettier) {
    execFileSync(prettier, ['--write', ...changed], {
      cwd: dir,
      stdio: 'ignore',
    });
    log.push({ formatted: changed });
  }
  return log;
}

async function preview(plan, outDir) {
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
  const residual = await residualFindings(plan, path.join(work, 'v12'));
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
  return { upgrade: tools.version, log, residual };
}

/**
 * Codemod findings still present after the codemods ran: a transform didn't
 * handle that use (a case it skips, or a bug). Rules marked `persists` are
 * skipped: their trigger stays by design (e.g. StructuredListWrapper
 * selection).
 */
async function residualFindings(plan, dir) {
  const after = await audit(dir, {
    components: plan.scope === 'all' ? undefined : plan.scope,
    paths: plan.paths ?? undefined,
  });
  const left = new Set(
    after.findings
      .filter((f) => f.outcome === 'codemod' && !f.persists)
      .map((f) => `${f.file}\0${f.symbol}\0${f.codemod}`)
  );
  return plan.codemods.flatMap((step) =>
    step.findings
      .map((symbol) => ({ symbol, step }))
      .filter(({ symbol }) =>
        step.files.some((file) =>
          left.has(`${file}\0${symbol}\0${step.codemod}`)
        )
      )
      .map(({ symbol, step }) => ({
        symbol,
        codemod: step.codemod,
        files: step.files.filter((file) =>
          left.has(`${file}\0${symbol}\0${step.codemod}`)
        ),
      }))
  );
}

/** Moves findings the preview showed a codemod didn't handle to not-covered. */
function applyResidual(plan, audited) {
  const residual = plan.preview?.residual ?? [];
  if (!residual.length) return;
  for (const r of residual)
    for (const file of r.files) {
      const f = audited.findings.find(
        (x) =>
          x.file === file && x.symbol === r.symbol && x.codemod === r.codemod
      );
      if (!f) continue;
      f.outcome = 'not-covered';
      f.note =
        `${r.codemod} left this unchanged in the preview (a case it doesn't handle). ${f.note ?? ''}`.trim();
      plan.notCovered.push(f);
    }
}

/**
 * The whole dry run: audit, plan, preview with its residual check, and (when
 * outDir is given) audit.json, plan.json, report.md and preview.diff.
 * Findings a codemod didn't handle in the preview come back as not-covered,
 * in both `result.findings` and `plan.notCovered`.
 */
export async function dryRun(
  target,
  {
    components,
    paths,
    outDir,
    preview: doPreview = true,
    target: versionTarget = 'latest',
  } = {}
) {
  const data = loadData();
  const result = await audit(target, { components, paths });
  const plan = buildPlan(
    result,
    data,
    planDependencies(target, { target: versionTarget })
  );
  const dir =
    outDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'carbon-v12-dryrun-'));
  fs.mkdirSync(dir, { recursive: true });
  if (doPreview && (plan.codemods.length || plan.dependencies.length))
    plan.preview = await preview(plan, dir);
  applyResidual(plan, result);
  if (outDir) {
    const write = (name, value) =>
      fs.writeFileSync(
        path.join(outDir, name),
        typeof value === 'string'
          ? value
          : `${JSON.stringify(value, null, 2)}\n`
      );
    write('audit.json', result);
    write('plan.json', plan);
    write('report.md', renderReport(plan, { outDir }));
  } else fs.rmSync(dir, { recursive: true, force: true });
  return { result, plan };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      components: { type: 'string' },
      paths: { type: 'string' },
      out: { type: 'string' },
      target: { type: 'string', default: 'latest' },
      'no-preview': { type: 'boolean', default: false },
    },
  });
  if (!positionals[0] || !['latest', 'data'].includes(values.target)) {
    console.error(
      'Usage: plan.mjs <app-dir> [--components A,B] [--paths dir,dir] [--target latest|data] [--out dir] [--no-preview]'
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
  await dryRun(target, {
    outDir,
    preview: !values['no-preview'],
    target: values.target,
    components: values.components
      ?.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    paths: values.paths
      ?.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  });
  console.log(path.join(outDir, 'report.md'));
}
