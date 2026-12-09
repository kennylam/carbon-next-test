import fs from 'node:fs';
import path from 'node:path';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.next',
  '.turbo',
  '.cache',
  'storybook-static',
  '__snapshots__',
]);
export const JS_EXT = /\.(m?[jt]sx?|cjs)$/;
export const STYLE_EXT = /\.(scss|css)$/;
export const HTML_EXT = /\.html$/;

/** Source files under `root`, relative and POSIX-style, sorted. */
export function listSourceFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith('.'))
          walk(path.join(dir, entry.name));
      } else if (
        (JS_EXT.test(entry.name) ||
          STYLE_EXT.test(entry.name) ||
          HTML_EXT.test(entry.name)) &&
        !entry.name.endsWith('.d.ts') &&
        !/\.config\.[cm]?[jt]s$/.test(entry.name)
      ) {
        out.push(
          path
            .relative(root, path.join(dir, entry.name))
            .split(path.sep)
            .join('/')
        );
      }
    }
  };
  walk(root);
  return out.sort();
}

/** Resolve a relative import from `fromFile` to a file in `files`. */
export function resolveRelative(fromFile, specifier, files) {
  if (!specifier.startsWith('.')) return null;
  // Bundler queries (`./page.html?raw`) name the same file.
  const base = path.posix.normalize(
    path.posix.join(
      path.posix.dirname(fromFile),
      specifier.replace(/\?.*$/, '')
    )
  );
  const candidates = [
    base,
    ...['.tsx', '.ts', '.jsx', '.js', '.mjs'].map((e) => base + e),
    ...['.tsx', '.ts', '.jsx', '.js'].map((e) => `${base}/index${e}`),
  ];
  return candidates.find((c) => files.has(c)) ?? null;
}
