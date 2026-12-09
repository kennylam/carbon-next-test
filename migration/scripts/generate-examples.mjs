#!/usr/bin/env node
/**
 * Writes the generated v11 examples under examples/generated/<ecosystem>/<framework>/<id>/.
 *
 *   node migration/scripts/generate-examples.mjs                  # every source
 *   node migration/scripts/generate-examples.mjs --source carbon/react
 *   node migration/scripts/generate-examples.mjs --source carbon/react --only components-button--default
 *   node migration/scripts/generate-examples.mjs --limit 5        # first 5 stories per source (smoke test)
 *
 * The generator owns `example.json` and `v11/` in each example and nothing
 * else: `v12.patch` and `result.json` belong to the runner and are kept.
 * Stories that no longer exist upstream lose their `example.json` and `v11/`;
 * the status script reports any leftover result as orphaned.
 *
 * `example.json` and `v11/` are gitignored. What gets committed per source is
 * `inputs.lock.json` (upstream version, git tag, a content hash and repairs per
 * example) and `history/<version>.json` (what changed in each upstream
 * release; see recordInputs).
 *
 * Dependencies: Carbon packages are `latest` (examples float on the newest
 * v11 release); every other package is pinned to the exact version Carbon
 * itself resolves at that release's git tag (resolutions.mjs), recorded in
 * inputs.lock.json `dependencies`. A package Carbon doesn't resolve fails the
 * example: no version is picked for it here. Examples never carry a lockfile.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { carbonResolutions, pinDependencies } from './resolutions.mjs';
import { SOURCES } from './sources.mjs';
import {
  fetchJson,
  generatedRoot,
  mapLimit,
  toJson,
  writeIfChanged,
  listFiles,
  importsOf,
  packageName,
} from './lib.mjs';

const UPSTREAM = 'carbon-design-system/carbon';
const BINARY =
  /\.(png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp4|webm|mp3|pdf)$/i;
const assetCache = new Map();

const { values } = parseArgs({
  options: {
    source: { type: 'string', multiple: true },
    only: { type: 'string', multiple: true },
    limit: { type: 'string' },
    concurrency: { type: 'string', default: '8' },
  },
});

const selected = values.source ?? Object.keys(SOURCES);
for (const key of selected) {
  if (!SOURCES[key]) {
    fail(`Unknown source ${key}. Known: ${Object.keys(SOURCES).join(', ')}`);
  }
}

let failed = false;
for (const key of selected) {
  const source = SOURCES[key];
  if (source.type !== 'stackblitz') {
    fail(`Source type ${source.type} is not implemented yet`);
  }
  const summary = await generateStackBlitz(key, source);
  console.log(
    `${key}: ${summary.total} stories from ${source.package}@${summary.version}; ` +
      `${summary.changed} changed, ${summary.removed} removed, ${summary.errors.length} failed`
  );
  for (const error of summary.errors) {
    console.error(`  ${error}`);
  }
  failed ||= summary.errors.length > 0;
}
process.exitCode = failed ? 1 : 0;

async function generateStackBlitz(key, source) {
  const base = `${source.storybook}/stackblitz`;
  const index = await fetchJson(`${base}/index.json`);
  if (index.package?.name !== source.package) {
    fail(
      `${base}/index.json is for ${index.package?.name}, expected ${source.package}`
    );
  }
  const gitTag = await findReleaseTag(source, index.package.version);
  let stories = index.stories;
  if (values.only) {
    stories = stories.filter((story) => values.only.includes(story.id));
  }
  if (values.limit) {
    stories = stories.slice(0, Number(values.limit));
  }

  const outDir = path.join(generatedRoot, key);
  const errors = [];
  const entries = {};
  const dependencies = { versions: {}, from: {} };
  let changed = 0;

  await mapLimit(stories, Number(values.concurrency), async (story) => {
    try {
      const project = await fetchJson(`${base}/${story.id}.json`);
      const result = await writeStackBlitzExample(path.join(outDir, story.id), {
        key,
        source,
        gitTag,
        story,
        project,
        url: `${base}/${story.id}.json`,
        dependencies,
      });
      entries[story.id] = {
        hash: result.hash,
        ...(result.repairs.length ? { repairs: result.repairs } : {}),
      };
      if (result.changed) changed++;
    } catch (error) {
      errors.push(`${story.id}: ${error.message}`);
    }
  });

  const full = !values.only && !values.limit;
  if (full && errors.length === 0) {
    await recordInputs(outDir, {
      type: 'stackblitz',
      package: index.package,
      gitTag,
      index: `${base}/index.json`,
      dependencies: sortedDependencies(dependencies),
      entries,
    });
  }

  // Orphans: only when generating the full index, never on --only/--limit runs.
  let removed = 0;
  if (full) {
    const current = new Set(index.stories.map((story) => story.id));
    let existing = [];
    try {
      existing = await fs.readdir(outDir, { withFileTypes: true });
    } catch {
      // first run
    }
    for (const entry of existing) {
      const id = entry.name;
      if (!entry.isDirectory() || current.has(id) || id === 'history') continue;
      const dir = path.join(outDir, id);
      await fs.rm(path.join(dir, 'v11'), { recursive: true, force: true });
      await fs.rm(path.join(dir, 'example.json'), { force: true });
      if ((await fs.readdir(dir)).length === 0) {
        await fs.rmdir(dir);
      }
      removed++;
    }
  }

  return {
    total: stories.length,
    version: index.package.version,
    changed,
    removed,
    errors,
  };
}

function sortedDependencies({ versions, from }) {
  const sort = (o) =>
    Object.fromEntries(
      Object.entries(o).sort(([a], [b]) => a.localeCompare(b))
    );
  return { versions: sort(versions), from: sort(from) };
}

async function writeStackBlitzExample(
  dir,
  { key, source, gitTag, story, project, url, dependencies }
) {
  const files = { ...project.files };
  if (!files['package.json']) {
    throw new Error('project has no package.json');
  }
  const pkg = JSON.parse(files['package.json']);
  const repairs = [];
  // The published projects carry binary story assets decoded as UTF-8, which
  // corrupts them (upstream tasks/storybook-stackblitz bug). Restore the real
  // bytes from the upstream source at the release tag.
  for (const file of Object.keys(files)) {
    if (BINARY.test(file)) {
      files[file] = await upstreamAsset(source, gitTag, file);
      if (!repairs.includes('restored-binary-assets')) {
        repairs.push('restored-binary-assets');
      }
    }
  }
  // Story files can import packages the project doesn't declare (e.g. React
  // story Sass using @carbon/styles), which only works through hoisting.
  // Declare them so the example is honest about what it uses.
  const declared = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
  ]);
  const missing = new Set();
  for (const [file, content] of Object.entries(files)) {
    const ext = path.extname(file);
    if (typeof content !== 'string' || !/^\.(m?[jt]sx?|s?css)$/.test(ext))
      continue;
    for (const specifier of importsOf(content, ext)) {
      if (/^(\.|https?:|data:|\/|node:|sass:)/.test(specifier)) continue;
      const name = packageName(specifier.replace(/^~/, ''));
      if (!declared.has(name)) missing.add(name);
    }
  }
  for (const name of [...missing].sort()) {
    (pkg.dependencies ??= {})[name] = 'latest';
    repairs.push(`declared-dependency:${name}`);
  }
  // Carbon's own resolutions for everything that isn't Carbon.
  const names = ['dependencies', 'devDependencies'].flatMap((f) =>
    Object.keys(pkg[f] ?? {})
  );
  const resolved = await carbonResolutions({
    gitTag,
    repoDir: source.repoDir,
    names,
  });
  const unresolved = [];
  for (const name of resolved.unresolved) {
    const pin = source.notResolvedByCarbon?.[name];
    if (!pin) {
      unresolved.push(name);
      continue;
    }
    resolved.versions[name] = pin.version;
    resolved.from[name] = `sources.mjs notResolvedByCarbon (${pin.reason})`;
  }
  if (unresolved.length)
    throw new Error(
      `not resolved by Carbon at ${gitTag}: ${unresolved.join(', ')}`
    );
  pinDependencies(pkg, resolved.versions);
  Object.assign(dependencies.versions, resolved.versions);
  Object.assign(dependencies.from, resolved.from);
  files['package.json'] = toJson(pkg);

  const v11 = path.join(dir, 'v11');
  let changed = false;

  // The generator owns v11/ entirely: drop files the project no longer has.
  const wanted = new Set(Object.keys(files));
  for (const file of await listFiles(v11)) {
    if (!wanted.has(file)) {
      await fs.rm(path.join(v11, file));
      changed = true;
    }
  }
  for (const [file, content] of Object.entries(files)) {
    if (file.includes('..') || path.isAbsolute(file)) {
      throw new Error(`unsafe path in project: ${file}`);
    }
    changed = (await writeIfChanged(path.join(v11, file), content)) || changed;
  }

  const [ecosystem, framework] = key.split('/');
  const meta = {
    id: story.id,
    ecosystem,
    framework,
    title: story.title,
    name: story.name,
    package: source.package,
    components: componentsUsed(framework, files),
    openFile: project.openFile,
    ...(repairs.length ? { repairs } : {}),
    source: {
      type: 'stackblitz',
      url,
      storybook: `${source.storybook}/?path=/story/${story.id}`,
    },
  };
  // No timestamps: example.json changes only when the example does.
  changed =
    (await writeIfChanged(path.join(dir, 'example.json'), toJson(meta))) ||
    changed;
  return { changed, hash: hashFiles(files), repairs };
}

/** Content hash of a project's files, independent of write order. */
function hashFiles(files) {
  const hash = createHash('sha256');
  for (const file of Object.keys(files).sort()) {
    hash.update(file).update('\0').update(files[file]).update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

/**
 * Writes inputs.lock.json (what the examples were generated from, one hash per
 * example) and, when anything changed, history/<version>.json. The history
 * entry for a release lists the inputs added, removed and changed since the
 * previous release, the repairs the generator still has to make, and the
 * repairs from the previous release that upstream has since fixed.
 * verify-examples.mjs adds build results to the same entry.
 */
async function recordInputs(outDir, { entries, ...meta }) {
  const lockPath = path.join(outDir, 'inputs.lock.json');
  const previous = await readJson(lockPath);
  const examples = Object.fromEntries(
    Object.entries(entries).sort(([a], [b]) => a.localeCompare(b))
  );
  const lock = { ...meta, examples };
  await writeIfChanged(lockPath, toJson(lock));

  const version = meta.package.version;
  const before = previous?.examples ?? {};
  const added = Object.keys(examples).filter((id) => !before[id]);
  const removed = Object.keys(before).filter((id) => !examples[id]);
  const changed = Object.keys(examples).filter(
    (id) => before[id] && before[id].hash !== examples[id].hash
  );
  const sameVersion = previous?.package?.version === version;
  if (sameVersion && !added.length && !removed.length && !changed.length) {
    return;
  }

  const historyPath = path.join(outDir, 'history', `${version}.json`);
  const existing = sameVersion ? await readJson(historyPath) : null;
  const previousVersion = existing
    ? existing.previous
    : (previous?.package?.version ?? null);
  const merge = (a = [], b = []) => [...new Set([...a, ...b])].sort();

  const repairs = repairsByKind(examples);
  const previousHistory = previousVersion
    ? await readJson(path.join(outDir, 'history', `${previousVersion}.json`))
    : null;
  const repairsResolved = {};
  for (const [kind, ids] of Object.entries(previousHistory?.repairs ?? {})) {
    const fixed = ids.filter(
      (id) => examples[id] && !(repairs[kind] ?? []).includes(id)
    );
    if (fixed.length) repairsResolved[kind] = fixed;
  }

  const entry = {
    package: meta.package.name,
    version,
    gitTag: meta.gitTag,
    previous: previousVersion,
    inputs: {
      added: merge(existing?.inputs.added, added),
      removed: merge(existing?.inputs.removed, removed),
      changed: merge(existing?.inputs.changed, changed),
    },
    repairs,
    repairsResolved,
    // Results of later steps, kept until those steps run again
    // (verify-examples.mjs, sweep-generated.mjs --build).
    ...(existing?.build ? { build: existing.build } : {}),
    ...(existing?.migration ? { migration: existing.migration } : {}),
  };
  await writeIfChanged(historyPath, toJson(entry));
}

function repairsByKind(examples) {
  const kinds = {};
  for (const [id, { repairs = [] }] of Object.entries(examples)) {
    for (const kind of repairs) (kinds[kind] ??= []).push(id);
  }
  return Object.fromEntries(
    Object.entries(kinds)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([kind, ids]) => [kind, ids.sort()])
  );
}

async function readJson(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

function upstreamAsset(source, gitTag, file) {
  const prefix = 'src/story-files/';
  if (!file.startsWith(prefix)) {
    throw new Error(`binary file outside story-files: ${file}`);
  }
  const url = `https://raw.githubusercontent.com/${UPSTREAM}/${gitTag}/packages/${source.repoDir}/${file.slice(prefix.length)}`;
  if (!assetCache.has(url)) {
    assetCache.set(
      url,
      (async () => {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) {
          throw new Error(`asset ${url} returned ${response.status}`);
        }
        return Buffer.from(await response.arrayBuffer());
      })()
    );
  }
  return assetCache.get(url);
}

/** The upstream v11 release tag whose package.json has this version. */
async function findReleaseTag(source, version) {
  const output = execFileSync(
    'git',
    [
      'ls-remote',
      '--tags',
      '--refs',
      `https://github.com/${UPSTREAM}.git`,
      'v11.*',
    ],
    { encoding: 'utf8' }
  );
  const tags = output
    .trim()
    .split('\n')
    .map((line) => line.split('refs/tags/')[1])
    .filter((tag) => tag && !tag.includes('-'))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    .slice(0, 15);
  for (const tag of tags) {
    const pkg = await fetchJson(
      `https://raw.githubusercontent.com/${UPSTREAM}/${tag}/packages/${source.repoDir}/package.json`
    ).catch(() => null);
    if (pkg?.version === version) {
      return tag;
    }
  }
  fail(`No upstream v11 tag found for ${source.package}@${version}`);
}

/** Carbon APIs a story uses, for scoping ("migrate only Button"). */
function componentsUsed(framework, files) {
  const found = new Set();
  const sources = Object.entries(files)
    .filter(([file]) => /\.(jsx?|tsx?)$/.test(file))
    .map(([, content]) => content);
  for (const code of sources) {
    if (framework === 'react') {
      const pattern = /import\s*\{([^}]*)\}\s*from\s*['"]@carbon\/react['"]/g;
      for (const [, names] of code.matchAll(pattern)) {
        for (const spec of names.split(',')) {
          const name = spec
            .trim()
            .split(/\s+as\s+/)[0]
            .replace(/^type\s+/, '');
          if (name) found.add(name);
        }
      }
    } else if (framework === 'web-components') {
      for (const [, tag] of code.matchAll(/<(cds-[a-z0-9-]+)/g)) {
        found.add(tag);
      }
    }
  }
  return [...found].sort();
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
