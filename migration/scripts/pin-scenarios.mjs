#!/usr/bin/env node
/**
 * Pins every scenario's non-Carbon dependencies: Carbon's own resolution
 * (resolutions.mjs, at the carbon/react source's release tag), else the
 * hand-kept `notResolvedByCarbon` in examples/scenarios/dependencies.json.
 * Carbon packages stay `latest`. Fails on a package neither covers.
 *
 * Also writes each scenario's v11/.npmrc (legacy-peer-deps): Carbon's
 * resolutions come from Yarn, which only warns on peer mismatches (e.g.
 * @testing-library/react 16.0.0 with React 19), where npm refuses to install.
 *
 *   node migration/scripts/pin-scenarios.mjs            # rewrite package.json files
 *   node migration/scripts/pin-scenarios.mjs --check    # exit 1 if any would change
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { generatedRoot, listExamples, scenariosRoot, toJson } from './lib.mjs';
import { carbonResolutions, pinDependencies } from './resolutions.mjs';

const readJson = async (f) => JSON.parse(await fs.readFile(f, 'utf8'));

/** Versions for `names`: Carbon's resolution, else the hand-kept pins. */
export const NPMRC =
  "# Carbon's resolutions come from Yarn, which only warns on peer mismatches.\nlegacy-peer-deps=true\n";

export async function scenarioVersions(names) {
  const file = path.join(scenariosRoot, 'dependencies.json');
  const config = await readJson(file);
  const { gitTag } = await readJson(
    path.join(generatedRoot, 'carbon', 'react', 'inputs.lock.json')
  );
  const r = await carbonResolutions({ gitTag, repoDir: 'react', names });
  const versions = { ...r.versions };
  const unresolved = [];
  for (const name of r.unresolved) {
    const pin = config.notResolvedByCarbon?.[name];
    if (pin) versions[name] = pin.version;
    else unresolved.push(name);
  }
  return { gitTag, versions, from: r.from, unresolved, config, file };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const { values } = parseArgs({
    options: { check: { type: 'boolean', default: false } },
  });
  const dirs = await listExamples(scenariosRoot);
  const pkgs = [];
  for (const dir of dirs) {
    const file = path.join(dir, 'v11', 'package.json');
    pkgs.push({ file, pkg: await readJson(file) });
  }
  const names = pkgs.flatMap(({ pkg }) =>
    ['dependencies', 'devDependencies'].flatMap((f) =>
      Object.keys(pkg[f] ?? {})
    )
  );
  const { gitTag, versions, from, unresolved, config, file } =
    await scenarioVersions(names);
  if (unresolved.length) {
    console.error(
      `Not resolved by Carbon at ${gitTag} and not in ${path.relative(process.cwd(), file)} notResolvedByCarbon: ${unresolved.join(', ')}`
    );
    process.exit(1);
  }
  const changed = [];
  for (const { file: f } of pkgs) {
    const rc = path.join(path.dirname(f), '.npmrc');
    if ((await fs.readFile(rc, 'utf8').catch(() => null)) !== NPMRC) {
      changed.push(path.relative(process.cwd(), rc));
      if (!values.check) await fs.writeFile(rc, NPMRC);
    }
  }
  for (const { file: f, pkg } of pkgs) {
    const before = toJson(pkg);
    pinDependencies(pkg, versions);
    const after = toJson(pkg);
    if (after !== before) {
      changed.push(path.relative(process.cwd(), f));
      if (!values.check) await fs.writeFile(f, after);
    }
  }
  const resolved = {
    carbonTag: gitTag,
    versions: Object.fromEntries(
      Object.entries(from)
        .sort()
        .map(([n]) => [n, versions[n]])
    ),
    from: Object.fromEntries(Object.entries(from).sort()),
  };
  const nextConfig = toJson({ ...config, resolved });
  const configChanged = nextConfig !== (await fs.readFile(file, 'utf8'));
  if (configChanged) {
    changed.push(path.relative(process.cwd(), file));
    if (!values.check) await fs.writeFile(file, nextConfig);
  }
  console.log(
    changed.length
      ? `${values.check ? 'would change' : 'pinned'}: ${changed.join(', ')}`
      : 'scenarios already pinned'
  );
  process.exit(values.check && changed.length ? 1 : 0);
}
