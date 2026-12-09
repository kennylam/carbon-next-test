/**
 * Minimal markup scanner for custom elements: the opening tags of elements
 * whose name has a hyphen, with their attributes. Works on HTML files and on
 * template text from scanJs (Lit `html` templates, innerHTML strings), where
 * an interpolation is `${}`. Not an HTML parser: enough to find which Carbon
 * elements an app renders and with which attributes.
 */

const lineAt = (text, index) => text.slice(0, index).split('\n').length;

/** Blank out <!-- comments -->, keeping offsets and newlines. */
const mask = (text) =>
  text.replace(/<!--[^]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));

/**
 * @param {string} text
 * @param {number} [firstLine] line of text's first character in its file
 * @returns {{tag, line, attrs: {name, binding, value, dynamic}[], selfClosing}[]}
 *   binding: '' (attribute), '.' (Lit property), '?' (Lit boolean attribute),
 *   '@' (Lit event listener). value: the static value, null when absent.
 */
export function scanMarkup(text, firstLine = 1) {
  const src = mask(text);
  const out = [];
  for (const m of src.matchAll(
    /<([a-z][a-z0-9]*-[a-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g
  )) {
    const body = m[2];
    const attrs = [];
    for (const a of body.matchAll(
      /([.?@]?)([^\s=/>"'.?@][^\s=/>"']*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
    )) {
      const value = a[3] ?? a[4] ?? a[5]?.replace(/\/$/, '') ?? null;
      attrs.push({
        name: a[2],
        binding: a[1],
        value,
        dynamic: value != null && value.includes('${}'),
      });
    }
    out.push({
      tag: m[1],
      line: firstLine - 1 + lineAt(src, m.index),
      attrs,
      selfClosing: /\/\s*$/.test(body),
    });
  }
  return out;
}

/** `<script type="module" src="…">` entries of an HTML file. */
export function moduleScripts(html) {
  return [...mask(html).matchAll(/<script\b([^>]*)>/g)]
    .map((m) => m[1])
    .filter((attrs) => /\btype\s*=\s*["']?module/.test(attrs))
    .map((attrs) => /\bsrc\s*=\s*["']([^"']+)["']/.exec(attrs)?.[1])
    .filter(Boolean);
}
