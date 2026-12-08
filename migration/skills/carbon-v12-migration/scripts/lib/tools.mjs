/**
 * Codemod tooling: @carbon/upgrade (for its transform files) and jscodeshift,
 * installed once per @carbon/upgrade version into the OS temp dir. The
 * @carbon/upgrade CLI isn't used: it prompts for a workspace even with --force.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runScssStep } from './scss-transforms.mjs';

const npm = (args, options = {}) =>
  execFileSync('npm', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });

const tagCache = new Map();
/** Version a dist-tag points at, or null. */
export function distTag(pkg, tag) {
  if (!tagCache.has(pkg)) {
    try {
      tagCache.set(pkg, JSON.parse(npm(['view', pkg, 'dist-tags', '--json'])));
    } catch {
      tagCache.set(pkg, {});
    }
  }
  return tagCache.get(pkg)[tag] ?? null;
}

export function ensureTools(codemods) {
  const version =
    distTag(codemods.package, 'v12-beta') ??
    distTag(codemods.package, codemods.tag);
  if (!version)
    throw new Error(`Can't resolve ${codemods.package}@${codemods.tag}`);
  const dir = path.join(os.tmpdir(), 'carbon-v12-migration', 'tools', version);
  const transforms = path.join(
    dir,
    'node_modules',
    '@carbon',
    'upgrade',
    'transforms'
  );
  const bin = path.join(dir, 'node_modules', '.bin', 'jscodeshift');
  if (!fs.existsSync(bin) || !fs.existsSync(transforms)) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}\n');
    npm(
      [
        'install',
        '--no-audit',
        '--no-fund',
        `${codemods.package}@${version}`,
        'jscodeshift@17',
      ],
      {
        cwd: dir,
      }
    );
  }
  return { version, transforms, bin };
}

/** The skill's own jscodeshift transforms (same layout as @carbon/upgrade). */
export const SKILL_TRANSFORMS = path.join(
  import.meta.dirname,
  '..',
  '..',
  'codemods',
  'transforms'
);

/**
 * Runs one codemod step ({ codemod, source, options, files }) in `dir`, on
 * the given files only (some transforms reprint files they don't change).
 */
export function runCodemod(tools, dir, step, parser = 'tsx') {
  if (step.source === 'skill-scss') return runScssStep(dir, step);
  const transforms =
    step.source === 'skill' ? SKILL_TRANSFORMS : tools.transforms;
  const args = [
    `--parser=${parser}`,
    '--extensions=tsx,ts,jsx,js',
    '-t',
    path.join(transforms, `${step.codemod}.js`),
    ...Object.entries(step.options ?? {})
      .filter(([, v]) => typeof v !== 'object')
      .map(([k, v]) => `--${k}=${v}`),
    ...step.files,
  ];
  const out = execFileSync(tools.bin, args, {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, BABEL_DISABLE_CACHE: '1' }, // else it writes node_modules/.cache into the app
  });
  const stat = (label) =>
    Number(new RegExp(`(\\d+) ${label}`).exec(out)?.[1] ?? 0);
  return {
    ok: stat('ok'),
    unmodified: stat('unmodified'),
    skipped: stat('skipped'),
    errors: stat('errors'),
  };
}
