/**
 * Versions for the packages an example uses that aren't Carbon's own: the
 * versions Carbon itself resolves at the release tag the example comes from.
 * Carbon packages stay on `latest` (v11 latest for inputs, the v12 dist-tag
 * for the target); everything else is pinned to Carbon's resolution, so no
 * other release (TypeScript, Vite, React…) changes a result.
 *
 * A package's version is the one the monorepo's yarn.lock at that tag
 * resolves for: the root package.json `resolutions` (they override every
 * declaration), else the range declared by the package's workspace
 * (packages/<repoDir>/package.json: dependencies, devDependencies), else by
 * the root package.json. A peer dependency (react, sass) uses the workspace's
 * devDependency of the same name. Failing those, a package with exactly one
 * version in the lockfile (a dependency of a dependency, e.g. lit-element via
 * lit) gets that version. Packages Carbon doesn't resolve come back
 * in `unresolved`; callers must not pick a version for them silently.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fetchJson } from './lib.mjs';

const UPSTREAM = 'carbon-design-system/carbon';
const raw = (tag, file) =>
  `https://raw.githubusercontent.com/${UPSTREAM}/${tag}/${file}`;

async function fetchText(url) {
  const cache = path.join(
    os.tmpdir(),
    'carbon-migration-cache',
    url.replace(/^https:\/\//, '').replaceAll('/', '__')
  );
  const hit = await fs.readFile(cache, 'utf8').catch(() => null);
  if (hit != null) return hit;
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`GET ${url}: ${res.status}`);
  const text = await res.text();
  await fs.mkdir(path.dirname(cache), { recursive: true });
  await fs.writeFile(cache, text);
  return text;
}

/** yarn berry lockfile -> Map(descriptor "name@npm:range" -> version). */
export function parseYarnLock(text) {
  const map = new Map();
  for (const block of text.split(/\n\n+/)) {
    const lines = block.split('\n');
    const head = lines[0];
    if (!head || head.startsWith('#') || head.startsWith('__metadata'))
      continue;
    const version = lines
      .find((l) => l.startsWith('  version: '))
      ?.slice('  version: '.length)
      .replace(/"/g, '');
    if (!version) continue;
    for (const d of head.replace(/:$/, '').split(', '))
      map.set(d.replace(/^"|"$/g, ''), version);
  }
  return map;
}

const tagCache = new Map();
async function carbonAt(gitTag, repoDir) {
  const key = `${gitTag}\0${repoDir}`;
  if (!tagCache.has(key))
    tagCache.set(
      key,
      Promise.all([
        fetchText(raw(gitTag, 'yarn.lock')).then(parseYarnLock),
        fetchJson(raw(gitTag, `packages/${repoDir}/package.json`)),
        fetchJson(raw(gitTag, 'package.json')),
      ])
    );
  return tagCache.get(key);
}

export const isCarbon = (name) => name.startsWith('@carbon/');

/**
 * @returns {{ versions: Record<string,string>, from: Record<string,string>, unresolved: string[] }}
 */
export async function carbonResolutions({ gitTag, repoDir, names }) {
  const [lock, workspace, root] = await carbonAt(gitTag, repoDir);
  const declared = (pkg, name) =>
    pkg.dependencies?.[name] ?? pkg.devDependencies?.[name] ?? null;
  const versions = {};
  const from = {};
  const unresolved = [];
  for (const name of [...new Set(names)].filter((n) => !isCarbon(n)).sort()) {
    let found = null;
    const forced = root.resolutions?.[name];
    const forcedVersion = forced && lock.get(`${name}@npm:${forced}`);
    if (forcedVersion)
      found = { version: forcedVersion, where: `root resolutions ${forced}` };
    for (const [where, pkg] of found
      ? []
      : [
          [`packages/${repoDir}`, workspace],
          ['root', root],
        ]) {
      const range = declared(pkg, name);
      const version = range && lock.get(`${name}@npm:${range}`);
      if (version) {
        found = { version, where: `${where} ${range}` };
        break;
      }
    }
    // Not declared by Carbon but installed as a dependency of something it
    // declares (lit-element through lit): the lockfile's version, when it
    // has exactly one.
    if (!found) {
      const locked = new Set(
        [...lock]
          .filter(([d]) => d.startsWith(`${name}@npm:`))
          .map(([, v]) => v)
      );
      if (locked.size === 1)
        found = { version: [...locked][0], where: 'only locked version' };
    }
    if (found) {
      versions[name] = found.version;
      from[name] = `${gitTag} yarn.lock (${found.where})`;
    } else unresolved.push(name);
  }
  return { versions, from, unresolved };
}

/**
 * Rewrites a package.json's dependency versions: Carbon packages to `latest`,
 * the rest to `versions` (exact). Returns the names left without a version.
 */
export function pinDependencies(pkg, versions) {
  const missing = [];
  for (const field of ['dependencies', 'devDependencies'])
    for (const name of Object.keys(pkg[field] ?? {})) {
      if (isCarbon(name)) pkg[field][name] = 'latest';
      else if (versions[name]) pkg[field][name] = versions[name];
      else missing.push(name);
    }
  return missing;
}
