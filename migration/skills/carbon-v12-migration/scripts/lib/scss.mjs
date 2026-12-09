/**
 * Minimal SCSS/CSS scanner: module loads (@use/@forward/@import, with the
 * variables a `with (…)` configures), @include calls, style rules with their
 * declarations, and uses of Carbon motion tokens. Enough to find what a v11
 * app loads from Carbon and which Carbon classes it overrides. Not a full
 * Sass parser: no control flow or placeholder evaluation.
 */

/** Blank out comments and string contents, keeping offsets and newlines. */
function mask(code) {
  let out = '';
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    const n = code[i + 1];
    if (c === '/' && n === '*') {
      const end = code.indexOf('*/', i + 2);
      const stop = end === -1 ? code.length : end + 2;
      out += code.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (c === '/' && n === '/' && code[i - 1] !== ':') {
      const end = code.indexOf('\n', i);
      const stop = end === -1 ? code.length : end;
      out += ' '.repeat(stop - i);
      i = stop;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

const lineAt = (code, index) => code.slice(0, index).split('\n').length;

/**
 * @param {string} code
 * @param {{prefix?: string}} [options]
 * @returns {{
 *   loads: {kind, url, namespace, line, config: {name, line}[]}[],
 *   includes: {name, line}[],
 *   motion: {kind: 'duration'|'easing'|'easings', token, curve?, mode?, line}[],
 *   rules: {selector, carbonClasses: string[], declarations: {property, value, line}[], line}[],
 * }}
 */
export function scanScss(code, { prefix = 'cds' } = {}) {
  const src = mask(code);
  const loads = [];
  const includes = [];
  const rules = [];
  const motion = [];

  for (const m of src.matchAll(/@(use|forward|import)\s+([^;]+);/g)) {
    const kind = m[1];
    const body = code.slice(m.index, m.index + m[0].length);
    const withAt = body.search(/\bwith\s*\(/);
    const config =
      withAt === -1
        ? []
        : [...body.slice(withAt).matchAll(/\$([\w-]+)\s*:/g)].map((v) => ({
            name: v[1],
            line: lineAt(src, m.index + withAt + v.index),
          }));
    for (const u of body.matchAll(/["']([^"']+)["']/g)) {
      const url = u[1];
      const ns = /\bas\s+([\w-]+|\*)/.exec(body)?.[1];
      loads.push({
        kind,
        url,
        namespace:
          kind === 'use'
            ? (ns ??
              url
                .split('/')
                .pop()
                .replace(/^_/, '')
                .replace(/\.s?css$/, ''))
            : null,
        line: lineAt(src, m.index),
        config,
      });
      if (kind !== 'import') break;
    }
  }
  for (const m of src.matchAll(/@include\s+([\w.-]+)/g))
    includes.push({ name: m[1], line: lineAt(src, m.index) });

  // Style rules: walk braces, tracking the selector stack.
  const stack = [];
  let start = 0;
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (c === '#' && src[i + 1] === '{') {
      // interpolation: skip to its closing brace
      i = src.indexOf('}', i);
      continue;
    }
    if (c === '{') {
      const header = code.slice(start, i).replace(/\s+/g, ' ').trim();
      const headerMasked = src.slice(start, i).trim();
      const isAt = headerMasked.startsWith('@');
      const parent = [...stack].reverse().find((s) => s.selector);
      const selector = isAt
        ? null
        : resolveSelector(header, parent?.selector ?? null).replaceAll(
            '#{$prefix}',
            prefix
          );
      const entry = {
        selector,
        declarations: [],
        line: lineAt(
          src,
          start +
            (src.slice(start, i).length -
              src.slice(start, i).trimStart().length)
        ),
      };
      if (selector) {
        entry.carbonClasses = [
          ...selector.matchAll(new RegExp(`\\.(${prefix}--[\\w-]+)`, 'g')),
        ].map((m) => m[1]);
        rules.push(entry);
      }
      stack.push(entry);
      start = i + 1;
    } else if (c === ';' || c === '}') {
      const stmt = src.slice(start, i);
      const decl = /^\s*([a-z-]+)\s*:\s*([^]*)$/i.exec(stmt);
      const current = stack[stack.length - 1];
      if (decl && current?.selector && !stmt.trim().startsWith('@'))
        current.declarations.push({
          property: decl[1].toLowerCase(),
          value: code.slice(start, i).split(':').slice(1).join(':').trim(),
          line: lineAt(src, start + stmt.length - stmt.trimStart().length),
        });
      if (c === '}') stack.pop();
      start = i + 1;
    }
  }

  // Motion tokens, with or without a module namespace (motion.$duration-…).
  for (const m of src.matchAll(
    /(?<![\w-])(?:[\w-]+\.)?\$((?:duration-)?(?:fast|moderate|slow)-\d+)(?![\w-])/g
  ))
    if (!/^\s*:/.test(src.slice(m.index + m[0].length)))
      motion.push({
        kind: 'duration',
        token: m[1],
        line: lineAt(src, m.index),
      });
  for (const m of src.matchAll(
    /(?<![\w-])(?:[\w-]+\.)?motion\(\s*['"]?(standard|entrance|exit)['"]?\s*,\s*['"]?(productive|expressive)['"]?\s*\)/g
  ))
    motion.push({
      kind: 'easing',
      token: `motion(${m[1]}, ${m[2]})`,
      curve: m[1],
      mode: m[2],
      line: lineAt(src, m.index),
    });
  for (const m of src.matchAll(/(?<![\w-])(?:[\w-]+\.)?\$easings(?![\w-])/g)) {
    const get =
      /^\s*,\s*['"]?(standard|entrance|exit)['"]?\s*,\s*['"]?(productive|expressive)['"]?/.exec(
        src.slice(m.index + m[0].length)
      );
    motion.push({
      kind: 'easings',
      token: '$easings',
      ...(get ? { curve: get[1], mode: get[2] } : {}),
      line: lineAt(src, m.index),
    });
  }
  return { loads, includes, rules, motion };
}

function resolveSelector(selector, parent) {
  if (!parent) return selector;
  const parents = parent.split(',').map((s) => s.trim());
  return selector
    .split(',')
    .map((s) => s.trim())
    .flatMap((s) =>
      parents.map((p) => (s.includes('&') ? s.replaceAll('&', p) : `${p} ${s}`))
    )
    .join(', ');
}
