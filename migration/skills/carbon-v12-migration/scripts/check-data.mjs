#!/usr/bin/env node
/**
 * Checks the curated data can produce good tasks: every rule that can make a
 * test break says why and what the v12 target is, and every blocked rule has
 * a reason and remedies with ids, and SKILL.md's `metadata.built-for` names
 * the versions data/versions.json was generated against. Exits 1 with the
 * problems.
 */
import path from 'node:path';
import { builtFor, loadData, readBuiltFor } from './lib/data.mjs';

export function checkData(data = loadData()) {
  const problems = [];
  const rules = [
    ...Object.entries(data.rules.defaults).map(([k, r]) => [
      `defaults.${k}`,
      r,
    ]),
    ...['props', 'values', 'elements', 'imports', 'detectors'].flatMap((g) =>
      data.rules.react[g].map((r, i) => [`react.${g}[${i}]`, r])
    ),
    ...['modules', 'selectors', 'motion'].flatMap((g) =>
      data.rules.styles[g].map((r, i) => [`styles.${g}[${i}]`, r])
    ),
    ...['imports', 'elements', 'attributes', 'detectors'].flatMap((g) =>
      data.rules.wc[g].map((r, i) => [`wc.${g}[${i}]`, r])
    ),
    ['wc.classFile', data.rules.wc.classFile],
    ['wc.register', data.rules.wc.register],
    ['wc.featureFlags.on', data.rules.wc.featureFlags.on],
    ['wc.featureFlags.off', data.rules.wc.featureFlags.off],
  ];
  for (const [id, r] of rules) {
    if (r.outcome === 'blocked') {
      if (!r.reason) problems.push(`${id}: blocked without a reason`);
      if (!r.remedies?.length) problems.push(`${id}: blocked without remedies`);
      for (const rem of r.remedies ?? [])
        if (typeof rem !== 'object' || !rem.id || !rem.text)
          problems.push(`${id}: remedy without id/text`);
    }
    if (r.testPatterns?.length && !r.testSuggestion)
      problems.push(
        `${id}: testPatterns without a testSuggestion (the task target)`
      );
    if (r.outcome === 'codemod' && !r.codemod)
      problems.push(`${id}: codemod outcome without a codemod`);
    if (
      r.codemod &&
      !data.codemods.transforms.some((t) => t.name === r.codemod && t.run)
    )
      problems.push(`${id}: codemod ${r.codemod} isn't a transform that runs`);
  }
  for (const c of data.testClassMap.classes)
    if (!c.evidence) problems.push(`test-class-map ${c.from}: no evidence`);
  const c4ip = data.ibmProducts;
  const runs = (name) =>
    data.codemods.transforms.some((t) => t.name === name && t.run);
  for (const [name, c] of Object.entries(c4ip.codemods)) {
    if (!runs(c.codemod))
      problems.push(
        `ibm-products ${name}: codemod ${c.codemod} isn't a transform that runs`
      );
    for (const a of c.also ?? [])
      if (!runs(a))
        problems.push(
          `ibm-products ${name}: also ${a} isn't a transform that runs`
        );
    if (!c.becomes || !c.note)
      problems.push(`ibm-products ${name}: codemod without becomes/note`);
  }
  for (const [id, g] of Object.entries(c4ip.blocked)) {
    if (!g.reason) problems.push(`ibm-products blocked.${id}: no reason`);
    for (const r of g.remedies ?? [])
      if (!r.id || !r.text)
        problems.push(`ibm-products blocked.${id}: remedy without id/text`);
  }
  for (const t of ['v12-ibm-products-to-core', 'v12-scss-ibm-products'])
    if (!runs(t))
      problems.push(`ibm-products: ${t} isn't a transform that runs`);
  const stamp = readBuiltFor();
  if (stamp !== builtFor(data.versions))
    problems.push(
      `SKILL.md metadata.built-for is ${stamp === null ? 'missing' : `"${stamp}"`}; data/versions.json says "${builtFor(data.versions)}" (refresh-data.mjs writes it)`
    );
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const problems = checkData();
  for (const p of problems) console.error(`✗ ${p}`);
  console.log(problems.length ? `${problems.length} problems` : 'data ok');
  process.exit(problems.length ? 1 : 0);
}
