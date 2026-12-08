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
    diff: {
      react: read('diff', 'react.json'),
      styles: read('diff', 'styles.json'),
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
