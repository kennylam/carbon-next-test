/**
 * The skill's Web Components transforms (codemods.json source: skill-markup).
 * Plain text edits on JS/TS and HTML files: import specifiers, custom element
 * tag names, and added barrel imports. Each is idempotent.
 *
 *   v12-wc-imports       side-effect imports of removed files become barrels:
 *                        components/page-header-deprecated/* -> page-header,
 *                        components/<name>/next/* -> <name>
 *   v12-wc-preview-tags  cds-preview-<name> -> cds-<name>
 *   v12-wc-register      adds `import '<barrel>';` after the file's imports
 *                        (step.options.imports: { file: [barrel, ...] })
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadTypeScript, scanJs } from './js.mjs';

const REMOVED_IMPORT =
  /^(\s*import\s*)(['"])(@carbon\/web-components\/(?:es|lib)\/components\/)(?:page-header-deprecated(?:\/[^'"]*)?|([^/'"]+)\/next(?:\/[^'"]*)?)\2(\s*;?)/gm;

export function rewriteRemovedImports(code) {
  let out = code.replace(
    REMOVED_IMPORT,
    (_, head, q, base, name, tail) =>
      `${head}${q}${base}${name ?? 'page-header'}/index.js${q}${tail}`
  );
  // Two removed files of one component can now be the same barrel import.
  const seen = new Set();
  out = out
    .split('\n')
    .filter((line) => {
      const m =
        /^\s*import\s*['"](@carbon\/web-components\/[^'"]+)['"]\s*;?\s*$/.exec(
          line
        );
      if (!m) return true;
      if (seen.has(m[1])) return false;
      seen.add(m[1]);
      return true;
    })
    .join('\n');
  return out;
}

export const renamePreviewTags = (code) =>
  code.replace(/\bcds-preview-(?=[a-z])/g, 'cds-');

export function addBarrelImports(file, code, barrels) {
  const scan = scanJs(file, code);
  const have = new Set(scan.imports.map((i) => i.source));
  const missing = [...new Set(barrels)].filter((b) => !have.has(b)).sort();
  if (!missing.length) return code;
  const quote = /import\s[^;]*?(['"])/.exec(code)?.[1] ?? "'";
  const semi = /from\s+['"][^'"]+['"]\s*;/.test(code) || !scan.imports.length;
  const lines = missing.map(
    (b) => `import ${quote}${b}${quote}${semi ? ';' : ''}`
  );
  const after = Math.max(
    0,
    ...scan.imports.filter((i) => i.endLine).map((i) => i.endLine)
  );
  const all = code.split('\n');
  all.splice(after, 0, ...lines);
  return all.join('\n');
}

export function runMarkupStep(dir, step) {
  const stats = { ok: 0, unmodified: 0, skipped: 0, errors: 0 };
  if (step.codemod === 'v12-wc-register') loadTypeScript(dir);
  for (const file of step.files) {
    const full = path.join(dir, file);
    try {
      const code = fs.readFileSync(full, 'utf8');
      const out =
        step.codemod === 'v12-wc-imports'
          ? rewriteRemovedImports(code)
          : step.codemod === 'v12-wc-preview-tags'
            ? renamePreviewTags(code)
            : step.codemod === 'v12-wc-register'
              ? addBarrelImports(
                  file,
                  code,
                  step.options?.imports?.[file] ?? []
                )
              : null;
      if (out == null) stats.skipped += 1;
      else if (out === code) stats.unmodified += 1;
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
