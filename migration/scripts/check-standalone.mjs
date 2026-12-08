#!/usr/bin/env node
/**
 * Checks that every example is standalone:
 *  - relative imports (JS/TS and Sass) resolve inside the example's own v11/ dir
 *  - bare imports name a package declared in the example's package.json
 *
 *   node migration/scripts/check-standalone.mjs [dir ...]   # default: all examples
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { builtinModules } from 'node:module';
import {
  generatedRoot,
  importsOf,
  listExamples,
  listFiles,
  packageName,
  scenariosRoot,
} from './lib.mjs';

const roots = process.argv.slice(2);
const exampleDirs = roots.length
  ? roots.map((dir) => path.resolve(dir))
  : [
      ...(await listExamples(generatedRoot)),
      ...(await listExamples(scenariosRoot)),
    ];

const builtins = new Set([
  ...builtinModules,
  ...builtinModules.map((name) => `node:${name}`),
]);
const problems = [];

for (const exampleDir of exampleDirs) {
  const project = path.join(exampleDir, 'v11');
  const pkg = JSON.parse(
    await fs.readFile(path.join(project, 'package.json'), 'utf8')
  );
  const declared = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
  ]);
  for (const file of await listFiles(project)) {
    const ext = path.extname(file);
    if (!/^\.(m?[jt]sx?|s?css)$/.test(ext)) continue;
    const code = await fs.readFile(path.join(project, file), 'utf8');
    for (const specifier of importsOf(code, ext)) {
      const where = `${path.relative(process.cwd(), path.join(project, file))}: '${specifier}'`;
      if (
        /^(https?:|data:|\/\/|~?\/)/.test(specifier) &&
        !specifier.startsWith('~@')
      ) {
        // URLs and root-relative public paths are not module imports.
        continue;
      }
      if (specifier.startsWith('.')) {
        const target = path.resolve(
          path.dirname(path.join(project, file)),
          specifier
        );
        if (!target.startsWith(project + path.sep)) {
          problems.push(`${where} escapes the example`);
        }
        continue;
      }
      if (builtins.has(specifier) || specifier.startsWith('sass:')) continue;
      const name = packageName(specifier.replace(/^~/, ''));
      if (!declared.has(name)) {
        problems.push(`${where} uses undeclared package ${name}`);
      }
    }
  }
}

if (problems.length) {
  console.error(
    `${problems.length} standalone problems:\n  ${problems.join('\n  ')}`
  );
  process.exitCode = 1;
} else {
  console.log(`${exampleDirs.length} examples are standalone`);
}
