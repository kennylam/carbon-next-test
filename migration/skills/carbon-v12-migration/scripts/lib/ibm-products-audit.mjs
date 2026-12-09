/**
 * Audit for @carbon/ibm-products (c4ip). ibm-products is deprecated at v12
 * and stays on v11 Carbon; what moved to @carbon/react (ADR 0009) moves with
 * a transform, and everything else is blocked with its alternatives
 * (data/ibm-products.json). The package, its Sass and its CSS are removed
 * only when nothing in the app imports from it afterwards.
 */
import { createRequire } from 'node:module';
import { scanScss } from './scss.mjs';

const require = createRequire(import.meta.url);
const {
  MOVES,
} = require('../../codemods/transforms/v12-ibm-products-to-core.js');

const PKG = '@carbon/ibm-products';
const TO_CORE = 'v12-ibm-products-to-core';
const fromPkg = (s) => s === PKG || s.startsWith(`${PKG}/`);
const strip = (s) => s.replace(/^~/, '');
/** Loads the whole of Carbon's styles, which include every migrated component. */
const FULL_CORE =
  /^@carbon\/(react|styles)(\/index\.scss|\/scss\/_?index(\.scss)?|\/css\/styles(\.min)?\.css)?$/;

export function auditIbmProducts({ files, scans, read, data, add }) {
  const t = data.ibmProducts;
  const blockedBy = new Map();
  for (const group of Object.values(t.blocked))
    for (const name of group.names) blockedBy.set(name, group);
  const doc = t.v12Doc;

  let used = false;
  let remains = false; // a c4ip import no transform removes
  const modules = new Set(); // core Sass modules the moved components need
  const entries = []; // { file, line, url, kind }
  let fullCore = false;

  for (const file of files) {
    const scan = scans.get(file);
    if (scan) {
      for (const imp of scan.imports) {
        if (FULL_CORE.test(imp.source)) fullCore = true;
        if (!fromPkg(imp.source)) continue;
        used = true;
        if (imp.source !== PKG || !imp.imported) {
          entries.push({ file, line: imp.line, url: imp.source, kind: 'js' });
          continue;
        }
        const name = imp.imported;
        const symbol = `import:${PKG}#${name}`;
        if (name === '*' || name === 'default') {
          remains = true;
          add(file, imp.line, symbol, 'ibm-products', {
            outcome: 'not-covered',
            v12Doc: doc,
            note: 'A namespace or default import of @carbon/ibm-products: the skill can only move named imports. Import the components by name first.',
          });
          continue;
        }
        if (MOVES[name]) {
          const to = MOVES[name];
          if (t.scss[to]) modules.add(t.scss[to]);
          add(file, imp.line, symbol, to, {
            outcome: 'codemod',
            codemod: TO_CORE,
            v12Doc: doc,
            note: `Import ${to} from @carbon/react${to === name ? '' : ` (was ${name})`}; its props are unchanged.`,
            testImpact: 'none',
          });
          for (const [prop, reason] of Object.entries(
            t.removedProps[name] ?? {}
          ))
            for (const el of scan.elements.filter(
              (e) =>
                e.local === imp.local && e.attrs.some((a) => a.name === prop)
            ))
              add(file, el.line, `${to}[${prop}]`, to, {
                outcome: 'blocked',
                v12Doc: doc,
                reason,
                remedies: [
                  {
                    id: 'remove',
                    text: `Remove ${prop} and do what it did another way (see the component's docs).`,
                  },
                ],
              });
          continue;
        }
        const codemod = t.codemods[name];
        if (codemod) {
          if (t.scss[codemod.becomes]) modules.add(t.scss[codemod.becomes]);
          add(
            file,
            imp.line,
            symbol,
            codemod.becomes.replace(/^preview__/, ''),
            {
              outcome: 'codemod',
              codemod: codemod.codemod,
              codemodAlso: [...(codemod.also ?? []), TO_CORE],
              v12Doc: doc,
              note: codemod.note,
              testImpact: 'markup',
              // Recomposed: snapshots break (markup), and it looks different,
              // which role/text tests don't catch (visual).
              alsoVisual: true,
            }
          );
          continue;
        }
        const base = name.replace(/^(preview|previewCandidate|unstable)__/, '');
        const group =
          blockedBy.get(name) ?? blockedBy.get(base) ?? t.defaultBlocked;
        remains = true;
        add(file, imp.line, symbol, base, {
          outcome: 'blocked',
          v12Doc: doc,
          reason: group.reason,
          remedies: group.remedies,
        });
      }
      continue;
    }
    if (!/\.s?css$/.test(file)) continue;
    for (const load of scanScss(read(file)).loads) {
      const url = strip(load.url);
      if (FULL_CORE.test(url)) fullCore = true;
      if (fromPkg(url)) {
        used = true;
        entries.push({ file, line: load.line, url, kind: 'scss' });
      }
    }
  }

  const removable = used && !remains;
  for (const e of entries) {
    const symbol = `entry:${e.url}`;
    if (!removable) {
      add(e.file, e.line, symbol, 'ibm-products', {
        outcome: 'no-change',
        v12Doc: doc,
        note: 'Stays while the app still imports from @carbon/ibm-products (blocked items above). ibm-products stays on v11 Carbon, so the app mixes Carbon majors until they are resolved.',
      });
      continue;
    }
    add(e.file, e.line, symbol, 'ibm-products', {
      outcome: 'codemod',
      codemod: e.kind === 'js' ? TO_CORE : 'v12-scss-ibm-products',
      codemodOptions:
        e.kind === 'js'
          ? { dropEntries: true }
          : { modules: fullCore ? [] : [...modules].sort() },
      v12Doc: doc,
      note: `${t.entries.reason}${
        e.kind === 'scss' && !fullCore && modules.size
          ? ` Loads ${[...modules]
              .sort()
              .map((m) => `@carbon/react/scss/components/${m}`)
              .join(', ')} instead.`
          : ''
      }`,
      testImpact: 'visual',
    });
  }
  return { used, removable };
}
