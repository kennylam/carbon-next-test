import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const migrationRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
export const generatedRoot = path.join(migrationRoot, 'examples', 'generated');
export const scenariosRoot = path.join(migrationRoot, 'examples', 'scenarios');

export async function fetchJson(url, { retries = 3 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
      }
      return await response.json();
    } catch (error) {
      if (attempt >= retries) {
        throw new Error(`GET ${url} failed: ${error.message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
  }
}

/** Runs `fn` over `items` with at most `limit` in flight. */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await fn(items[index], index);
      }
    })
  );
  return results;
}

/** Stable JSON: sorted keys are left to callers; always 2-space + newline. */
export function toJson(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

/** Writes only when the content differs, so regeneration is diff-quiet. */
export async function writeIfChanged(file, content) {
  try {
    const current = await fs.readFile(file);
    if (
      Buffer.isBuffer(content)
        ? current.equals(content)
        : current.toString('utf8') === content
    ) {
      return false;
    }
  } catch {
    // missing file
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
  return true;
}

export async function listFiles(dir, base = dir) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      files.push(...(await listFiles(full, base)));
    } else {
      files.push(path.relative(base, full).split(path.sep).join('/'));
    }
  }
  return files.sort();
}

/** Directories holding an example (contain example.json or scenario.json). */
export async function listExamples(root) {
  const found = [];
  async function walk(dir) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const names = entries.map((entry) => entry.name);
    if (names.includes('example.json') || names.includes('scenario.json')) {
      found.push(dir);
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name !== 'node_modules') {
        await walk(path.join(dir, entry.name));
      }
    }
  }
  await walk(root);
  return found.sort();
}

/** Module specifiers imported by a JS/TS or Sass/CSS file. */
export function importsOf(code, ext) {
  const specifiers = [];
  if (ext === '.scss' || ext === '.css') {
    for (const [, spec] of code.matchAll(
      /@(?:use|forward|import)\s+['"]([^'"]+)['"]/g
    )) {
      specifiers.push(spec);
    }
    return specifiers;
  }
  const patterns = [
    /\bimport\s+(?:type\s+)?(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/g,
    /\bexport\s+[^'"]*?\sfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const [, spec] of code.matchAll(pattern)) {
      specifiers.push(spec);
    }
  }
  return specifiers;
}

export function packageName(specifier) {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}
