/**
 * Test-environment fixes (plan.testEnvFixes): changes to the app's test setup
 * rather than to a test. Each is scripted (update-tests.mjs --test-env) when
 * the app has the file it goes in, else a task with the exact code.
 *
 *   element-internals  v12 Web Components form controls call ElementInternals
 *                      form methods while upgrading; jsdom has
 *                      attachInternals() but none of them. A stub of the nine
 *                      members Carbon's form-associated mixin uses goes into
 *                      the test setup file.
 *   jsdom-globals      browser APIs the imported Carbon barrels use that jsdom
 *                      lacks (ResizeObserver, IntersectionObserver): no-op
 *                      classes go into the test setup file.
 *   vitest-inline      some barrels import @carbon/icons subpaths without a
 *                      file extension; Vitest loads node_modules with Node's
 *                      resolver, which rejects them. Inlining
 *                      @carbon/web-components (test.server.deps.inline) has
 *                      Vite resolve them, as the build does.
 */
import fs from 'node:fs';
import path from 'node:path';

const MARKER = {
  'element-internals':
    'carbon-v12-migration: ElementInternals form methods for jsdom',
  'jsdom-globals': 'carbon-v12-migration: browser APIs jsdom lacks',
};

/** Valid as both TypeScript and JavaScript. */
export const ELEMENT_INTERNALS_STUB = `// ${MARKER['element-internals']}.
// Carbon v12 Web Components form controls are form-associated; jsdom has
// attachInternals() but not its form methods, so without these the elements
// fail to upgrade in tests. Remove once jsdom implements them.
if (
  typeof ElementInternals !== 'undefined' &&
  !('setFormValue' in ElementInternals.prototype)
) {
  Object.assign(ElementInternals.prototype, {
    setFormValue() {},
    setValidity() {},
    checkValidity() {
      return true;
    },
    reportValidity() {
      return true;
    },
  });
  Object.defineProperties(ElementInternals.prototype, {
    form: { get: () => null, configurable: true },
    labels: { get: () => [], configurable: true },
    validationMessage: { get: () => '', configurable: true },
    willValidate: { get: () => true, configurable: true },
    validity: {
      get: () => ({
        valid: true,
        badInput: false,
        customError: false,
        patternMismatch: false,
        rangeOverflow: false,
        rangeUnderflow: false,
        stepMismatch: false,
        tooLong: false,
        tooShort: false,
        typeMismatch: false,
        valueMissing: false,
      }),
      configurable: true,
    },
  });
}
`;

/** No-op observers. Valid as both TypeScript and JavaScript. */
export const globalsStub = (globals) => `// ${MARKER['jsdom-globals']}.
// Carbon v12 Web Components use these; jsdom doesn't implement them, so
// elements that observe their size or visibility throw when connected.
for (const name of [${globals.map((g) => `'${g}'`).join(', ')}]) {
  if (!(name in globalThis))
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: class {
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      },
    });
}
`;

export const VITEST_INLINE = `server: { deps: { inline: ['@carbon/web-components'] } },`;

/** What a fix adds and where, for the report and the task. */
export function describeTestEnvFix(fix) {
  if (fix.kind === 'vitest-inline')
    return {
      title: 'Test config: let Vitest resolve Carbon Web Components',
      file: fix.config,
      code: `test: {\n  ${VITEST_INLINE}\n  // …\n}`,
      how: `Add this to the \`test\` block of \`${fix.config ?? 'the Vitest config'}\` (merge with an existing \`server.deps.inline\`)`,
    };
  return {
    title:
      fix.kind === 'element-internals'
        ? 'Test setup: ElementInternals form methods for jsdom'
        : `Test setup: ${fix.globals.join(', ')} for jsdom`,
    file: fix.setupFile,
    code:
      fix.kind === 'element-internals'
        ? ELEMENT_INTERNALS_STUB
        : globalsStub(fix.globals),
    how: fix.setupFile
      ? `Append this to \`${fix.setupFile}\``
      : `The tests run in jsdom without a setup file. Create one (e.g. \`src/setup-tests.ts\`) containing the code below, and register it in \`${fix.config ?? 'package.json'}\` (Vitest: \`test.setupFiles\`; Jest: \`setupFiles\`)`,
  };
}

/** Adds `server.deps.inline` to a config's single `test: {` block; null if it can't safely. */
export function addVitestInline(code) {
  const blocks = [...code.matchAll(/\btest\s*:\s*\{/g)];
  if (blocks.length !== 1 || /\bserver\s*:/.test(code)) return null;
  const at = blocks[0].index + blocks[0][0].length;
  const indent =
    /\n([ \t]*)\S/.exec(code.slice(at))?.[1] ??
    `${/([ \t]*)[^\n]*$/.exec(code.slice(0, blocks[0].index))[1]}  `;
  return `${code.slice(0, at)}\n${indent}${VITEST_INLINE}${code.slice(at)}`;
}

/** Applies a fix to the app. Idempotent. */
export function applyTestEnvFix(dir, fix) {
  const result = (ok, extra) => ({ kind: fix.kind, ok, ...extra });
  if (fix.kind === 'vitest-inline') {
    if (!fix.config) return result(false, { why: 'no Vitest config' });
    const file = path.join(dir, fix.config);
    const code = fs.readFileSync(file, 'utf8');
    if (/['"]@carbon\/web-components['"]/.test(code))
      return result(true, { file: fix.config, already: true });
    const out = addVitestInline(code);
    if (!out)
      return result(false, {
        why: 'no single test block without a server key',
      });
    fs.writeFileSync(file, out);
    return result(true, { file: fix.config });
  }
  if (!MARKER[fix.kind])
    return result(false, { why: `unknown fix ${fix.kind}` });
  if (!fix.setupFile) return result(false, { why: 'no test setup file' });
  const file = path.join(dir, fix.setupFile);
  const code = fs.readFileSync(file, 'utf8');
  if (code.includes(MARKER[fix.kind]))
    return result(true, { file: fix.setupFile, already: true });
  fs.writeFileSync(
    file,
    `${code.replace(/\s*$/, '\n')}\n${describeTestEnvFix(fix).code}`
  );
  return result(true, { file: fix.setupFile });
}
