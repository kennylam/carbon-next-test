import fs from 'node:fs';
import path from 'node:path';

export const skillRoot = path.resolve(import.meta.dirname, '..', '..');
const dataDir = path.join(skillRoot, 'data');

const read = (...parts) =>
  JSON.parse(fs.readFileSync(path.join(dataDir, ...parts), 'utf8'));

let cache;
export function loadData() {
  cache ??= {
    rules: read('rules.json'),
    codemods: read('codemods.json'),
    versions: read('versions.json'),
    testClassMap: read('test-class-map.json'),
    ibmProducts: read('ibm-products.json'),
    diff: {
      react: read('diff', 'react.json'),
      styles: read('diff', 'styles.json'),
      motion: read('diff', 'motion.json'),
      webComponents: read('diff', 'web-components.json'),
    },
    api: {
      v11: { styles: read('api', 'v11', 'styles.json') },
      v12: {
        styles: read('api', 'v12', 'styles.json'),
        webComponents: read('api', 'v12', 'web-components.json'),
      },
    },
  };
  return cache;
}

/**
 * The v12 release the data was generated against, as SKILL.md's frontmatter
 * states it (`metadata.built-for`): the in-scope packages at their exact
 * versions from versions.json. check-data.mjs fails when the two disagree.
 */
const STAMPED = ['@carbon/react', '@carbon/web-components', '@carbon/styles'];
export const builtFor = (versions) =>
  STAMPED.filter((n) => versions.v12[n])
    .map((n) => `${n}@${versions.v12[n]}`)
    .join(' ');

const SKILL_MD = path.join(skillRoot, 'SKILL.md');
// The key and its value up to the next key or the end of the frontmatter.
// Prettier may fold a long value onto quoted continuation lines.
const BUILT_FOR = /^ {2}built-for:([^\n]*(?:\n {3,}[^\n]*)*)/m;
const frontmatter = (text) => text.match(/^---\n[\s\S]*?\n---\n/)?.[0] ?? '';
/** `metadata.built-for` from SKILL.md's frontmatter, or null. */
export function readBuiltFor() {
  const m = frontmatter(fs.readFileSync(SKILL_MD, 'utf8')).match(BUILT_FOR);
  if (!m) return null;
  return m[1]
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2');
}
/** Rewrites `metadata.built-for` in SKILL.md; returns true when it changed. */
export function writeBuiltFor(versions) {
  const text = fs.readFileSync(SKILL_MD, 'utf8');
  if (readBuiltFor() === builtFor(versions)) return false;
  const head = frontmatter(text);
  if (!BUILT_FOR.test(head))
    throw new Error(`${SKILL_MD}: no metadata.built-for to update`);
  const next = head.replace(BUILT_FOR, `  built-for: '${builtFor(versions)}'`);
  fs.writeFileSync(SKILL_MD, next + text.slice(head.length));
  return true;
}

/** Removed Sass module subpaths per package (`scss/components/...`). */
export function removedScssModules(data) {
  return {
    '@carbon/react': new Set(data.diff.react.scssModules?.removed ?? []),
    '@carbon/styles': new Set(data.diff.styles.scssModules?.removed ?? []),
  };
}

/** test-class-map.json entries with the app's prefix applied. */
export function testClassMap(data, prefix = 'cds') {
  return data.testClassMap.classes.map((c) => ({
    ...c,
    from: c.from.replace(/^cds--/, `${prefix}--`),
    to: c.to.replace(/^cds--/, `${prefix}--`),
  }));
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Replaces whole class names (not prefixes of longer ones). */
export function applyClassMap(text, map) {
  let out = text;
  const used = [];
  for (const c of map) {
    const re = new RegExp(`(?<![\\w-])${escape(c.from)}(?![\\w-])`, 'g');
    if (re.test(out)) {
      used.push(c);
      out = out.replace(re, c.to);
    }
  }
  return { text: out, used };
}
