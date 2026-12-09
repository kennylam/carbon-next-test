/**
 * Test-environment fixes (plan.testEnvFixes): changes to the app's test setup
 * rather than to a test.
 *
 *   element-internals  v12 Web Components form controls call ElementInternals
 *                      form methods while upgrading; jsdom has
 *                      attachInternals() but none of them. A stub of the nine
 *                      members Carbon's form-associated mixin uses goes into
 *                      the test setup file.
 */
import fs from 'node:fs';
import path from 'node:path';

const MARKER = 'carbon-v12-migration: ElementInternals form methods for jsdom';

/** Valid as both TypeScript and JavaScript. */
export const ELEMENT_INTERNALS_STUB = `// ${MARKER}.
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

/** Appends the stub to the fix's setup file. Idempotent. */
export function applyTestEnvFix(dir, fix) {
  if (fix.kind !== 'element-internals')
    return { ...fix, ok: false, why: `unknown fix ${fix.kind}` };
  if (!fix.setupFile)
    return { kind: fix.kind, ok: false, why: 'no test setup file' };
  const file = path.join(dir, fix.setupFile);
  const code = fs.readFileSync(file, 'utf8');
  if (code.includes(MARKER))
    return { kind: fix.kind, file: fix.setupFile, ok: true, already: true };
  fs.writeFileSync(
    file,
    `${code.replace(/\s*$/, '\n')}\n${ELEMENT_INTERNALS_STUB}`
  );
  return { kind: fix.kind, file: fix.setupFile, ok: true };
}
