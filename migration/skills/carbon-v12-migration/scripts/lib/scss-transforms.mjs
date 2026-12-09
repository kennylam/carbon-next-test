/**
 * Sass transforms for the v12 migration. @carbon/upgrade has no Sass
 * transform type, so these are text edits guided by lib/scss.mjs, kept
 * minimal so the rest of the file is byte-for-byte unchanged.
 *
 *   v12-scss-modules          removed Carbon Sass modules (MODULES below)
 *   v12-scss-remove-override  remedy: delete the declarations at given lines,
 *                             and the rule if it ends up empty
 *   v12-scss-ibm-products     remove @carbon/ibm-products loads; with
 *                             `modules`, load those @carbon/react component
 *                             modules in their place (when the app doesn't
 *                             load all of @carbon/react)
 */
import fs from 'node:fs';
import path from 'node:path';
import { scanScss } from './scss.mjs';

const PACKAGES = ['@carbon/react', '@carbon/styles'];

/**
 * Removed module (path under the package) -> what replaces it.
 * `replace`: module to @use instead (null: drop the load).
 * `mixins`: mixins of the removed module whose @include is dropped.
 */
export const MODULES = {
  'scss/components/page-header/page-header': {
    replace: 'scss/components/page-header',
    mixins: ['page-header'],
  },
  'scss/components/pagination/unstable_pagination': {
    replace: null,
    mixins: ['unstable_pagination'],
  },
};

const lineStart = (code, i) => code.lastIndexOf('\n', i - 1) + 1;
const lineEnd = (code, i) => {
  const n = code.indexOf('\n', i);
  return n === -1 ? code.length : n + 1;
};

/** Index of the start of 1-based `line`. */
function offsetOfLine(code, line) {
  let i = 0;
  for (let l = 1; l < line; l += 1) i = code.indexOf('\n', i) + 1;
  return i;
}

function parseLoad(url) {
  const clean = url.replace(/^~/, '');
  const pkg = PACKAGES.find((p) => clean.startsWith(`${p}/`));
  if (!pkg) return null;
  const sub = clean
    .slice(pkg.length + 1)
    .replace(/\/_([^/]+)$/, '/$1')
    .replace(/\.s?css$/, '');
  return { pkg, sub };
}

/** Returns new code, or null when nothing changed or it can't be done safely. */
export function transformModules(code) {
  const { loads } = scanScss(code);
  const edits = []; // [start, end, text]
  const dropIncludes = []; // { namespace, mixin }

  for (const load of loads) {
    const parsed = parseLoad(load.url);
    const entry = parsed && MODULES[parsed.sub];
    if (!entry) continue;
    if (load.kind === 'forward') return null; // re-exported: the user's API changes
    const start = offsetOfLine(code, load.line);
    const stmtEnd = code.indexOf(';', start);
    const stmt = code.slice(start, stmtEnd + 1);
    if (/\bwith\s*\(/.test(stmt)) return null; // configured module
    const end = lineEnd(code, stmtEnd);
    const replacement = entry.replace
      ? `${stmt.slice(0, stmt.search(/\S/))}@use '${parsed.pkg}/${entry.replace}';\n`
      : '';
    edits.push([start, end, replacement]);
    for (const mixin of entry.mixins)
      dropIncludes.push({
        namespace: load.kind === 'import' ? '' : load.namespace,
        mixin,
      });
  }
  if (!edits.length) return null;

  for (const { namespace, mixin } of dropIncludes) {
    const name =
      namespace && namespace !== '*' ? `${namespace}\\.${mixin}` : mixin;
    const re = new RegExp(
      `^[ \\t]*@include\\s+${name}\\s*(\\([^;]*\\))?\\s*;[ \\t]*\\n?`,
      'gm'
    );
    for (const m of code.matchAll(re))
      edits.push([m.index, m.index + m[0].length, '']);
  }

  edits.sort((a, b) => b[0] - a[0]);
  let out = code;
  for (const [s, e, t] of edits) out = out.slice(0, s) + t + out.slice(e);
  return out.replace(/\n{3,}/g, '\n\n');
}

/**
 * Removes @use/@forward/@import of @carbon/ibm-products. The first one is
 * replaced by a load of each `modules` entry (@carbon/react/scss/components/
 * <module>) the file doesn't load yet, with the same at-rule (@import files
 * keep @import). Returns null when nothing changed.
 */
export function removeIbmProducts(code, modules = []) {
  const { loads } = scanScss(code);
  const hits = loads.filter((l) =>
    /^@carbon\/ibm-products(\/|$)/.test(l.url.replace(/^~/, ''))
  );
  if (!hits.length) return null;
  const loaded = new Set(loads.map((l) => l.url.replace(/^~/, '')));
  const edits = [];
  hits.forEach((load, i) => {
    const start = offsetOfLine(code, load.line);
    const stmtEnd = code.indexOf(';', start);
    const indent = code.slice(start, stmtEnd).match(/^[ \t]*/)[0];
    const rule = load.kind === 'import' ? '@import' : '@use';
    const add =
      i === 0
        ? modules
            .map((m) => `@carbon/react/scss/components/${m}`)
            .filter((url) => !loaded.has(url))
            .map((url) => `${indent}${rule} '${url}';\n`)
            .join('')
        : '';
    edits.push([start, lineEnd(code, stmtEnd), add]);
  });
  edits.sort((a, b) => b[0] - a[0]);
  let out = code;
  for (const [st, e, t] of edits) out = out.slice(0, st) + t + out.slice(e);
  return out;
}

/** Deletes declarations starting on `lines`; drops rules left empty. */
export function removeOverrides(code, lines) {
  const wanted = new Set(lines.map(Number));
  const { rules } = scanScss(code);
  const edits = [];
  for (const rule of rules) {
    const hits = rule.declarations.filter((d) => wanted.has(d.line));
    if (!hits.length) continue;
    const start = offsetOfLine(code, rule.line);
    const open = code.indexOf('{', start);
    const close = matchingBrace(code, open);
    const body = code.slice(open + 1, close);
    const onlyThese =
      rule.declarations.length === hits.length && !/[{]/.test(body);
    if (onlyThese) {
      // the whole rule, the // comment lines right above it, and one blank
      // line before those if any
      let s = lineStart(code, start);
      while (s > 0) {
        const prev = lineStart(code, s - 1);
        if (!/^[ \t]*\/\//.test(code.slice(prev, s))) break;
        s = prev;
      }
      if (code.slice(s - 2, s) === '\n\n') s -= 1;
      edits.push([s, lineEnd(code, close), '']);
      continue;
    }
    for (const d of hits) {
      const s = offsetOfLine(code, d.line);
      const semi = code.indexOf(';', s);
      edits.push([lineStart(code, s), lineEnd(code, semi), '']);
    }
  }
  if (!edits.length) return null;
  edits.sort((a, b) => b[0] - a[0]);
  let out = code;
  for (const [s, e, t] of edits) out = out.slice(0, s) + t + out.slice(e);
  return out;
}

function matchingBrace(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === '{') depth += 1;
    else if (code[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return code.length - 1;
}

/** Runs a Sass step ({ codemod, files, options }) in `dir`. */
export function runScssStep(dir, step) {
  const stats = { ok: 0, unmodified: 0, skipped: 0, errors: 0 };
  for (const file of step.files) {
    const full = path.join(dir, file);
    try {
      const code = fs.readFileSync(full, 'utf8');
      const out =
        step.codemod === 'v12-scss-modules'
          ? transformModules(code)
          : step.codemod === 'v12-scss-ibm-products'
            ? removeIbmProducts(code, step.options?.modules ?? [])
            : removeOverrides(code, step.options?.lines?.[file] ?? []);
      if (out == null || out === code) stats.unmodified += 1;
      else {
        fs.writeFileSync(full, out);
        stats.ok += 1;
      }
    } catch {
      stats.errors += 1;
    }
  }
  return stats;
}
