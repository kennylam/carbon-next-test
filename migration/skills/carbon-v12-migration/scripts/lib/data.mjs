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
