/**
 * The Web Components part of the audit (@carbon/web-components v2 -> v3).
 * What an app imports from the package, which Carbon elements it renders (in
 * HTML files and in JS templates and strings) with which attributes, and
 * whether each rendered element is still registered in v12, where importing a
 * class file registers nothing and registration is no longer transitive.
 */
import path from 'node:path';
import { moduleScripts, scanMarkup } from './markup.mjs';

const PKG = '@carbon/web-components';
const COMPONENT =
  /^@carbon\/web-components\/(?:es|lib)\/components\/([^/]+)(?:\/(.+))?$/;
const ROOT = /^@carbon\/web-components(\/es(\/index(\.js)?)?)?$/;
const V12_FLAG = /^enable-(v12-[a-z0-9-]+|focus-wrap-without-sentinels)$/;

const pascal = (kebab) =>
  kebab.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase());
const componentOf = (tag) => pascal(tag.replace(/^cds-(preview-)?/, ''));

/**
 * @param {object} o
 * @param {string[]} o.files       non-test source files (JS and HTML)
 * @param {Map} o.scans            JS file -> scanJs result
 * @param {(f: string) => string} o.read
 * @param {object} o.data          loadData()
 * @param {Function} o.add         audit's add(file, line, symbol, component, rule, extra)
 * @returns {{formControls: string[], barrels: string[]} | null} null when the
 *   app doesn't use @carbon/web-components; formControls: the form-associated
 *   v12 elements it renders (they need ElementInternals form methods, which
 *   jsdom lacks); barrels: the v12 barrels it imports once the codemods ran
 */
export function auditWebComponents({ files, scans, read, data, add }) {
  const rules = data.rules.wc;
  const { defaults } = data.rules;
  const diff = data.diff.webComponents;
  const v12 = data.api.v12.webComponents;
  const removedModules = new Set(diff.esModules?.removed ?? []);
  const removedTags = new Set(diff.elements?.removed ?? []);

  const jsFiles = files.filter((f) => scans.has(f));
  const htmlFiles = files.filter((f) => f.endsWith('.html'));
  const usesPackage = jsFiles.some((f) =>
    scans.get(f).imports.some((i) => i.source.startsWith(PKG))
  );
  if (!usesPackage) return null;
  const formControls = new Set();
  const isFormControl = (tag) =>
    ['form', 'willValidate'].every((p) =>
      v12.elements[tag]?.properties?.includes(p)
    );

  // Barrels the app imports once the import transforms have run.
  const barrelsImported = new Set();
  for (const file of jsFiles)
    for (const imp of scans.get(file).imports) {
      if (imp.typeOnly) continue;
      if (ROOT.test(imp.source)) {
        barrelsImported.add('index.js');
        continue;
      }
      const m = COMPONENT.exec(imp.source);
      if (!m) continue;
      const sub = m[2]?.replace(/\.js$/, '');
      if (sub?.split('/').pop() === 'defs') continue;
      const name = m[1] === 'page-header-deprecated' ? 'page-header' : m[1];
      barrelsImported.add(`components/${name}/index.js`);
    }
  const registered = new Set(
    [...barrelsImported].flatMap((b) => v12.barrels[b] ?? [])
  );
  // The smallest barrel that registers a tag.
  const barrelFor = (tag) =>
    Object.entries(v12.barrels)
      .filter(([b, tags]) => b !== 'index.js' && tags.includes(tag))
      .sort(([, a], [, b]) => a.length - b.length)[0]?.[0];

  function auditImports(file, scan) {
    for (const imp of scan.imports) {
      if (!imp.source.startsWith(PKG) || imp.typeOnly) continue;
      const symbol = `import:${imp.source}`;
      const rule = rules.imports.find((r) =>
        new RegExp(r.match).test(imp.source)
      );
      const m = COMPONENT.exec(imp.source);
      const component = m ? pascal(m[1]) : 'WebComponents';
      if (rule) {
        // A value import of a removed file can't just point at the barrel
        // (barrels have no default export).
        const valueOfRemoved =
          rule.codemod === 'v12-wc-imports' && imp.imported;
        add(
          file,
          imp.line,
          symbol,
          component,
          valueOfRemoved
            ? { ...defaults.removedWcModule, v12Doc: rule.v12Doc }
            : rule
        );
        continue;
      }
      const rel = imp.source.replace(/^@carbon\/web-components\/es\//, '');
      if (rel !== imp.source && removedModules.has(rel)) {
        add(file, imp.line, symbol, component, defaults.removedWcModule);
        continue;
      }
      const sub = m?.[2]?.replace(/\.js$/, '');
      if (!sub || sub === 'index' || sub.split('/').pop() === 'defs') continue;
      // A value import beside the component's barrel is what
      // wc-add-barrel-imports leaves: nothing to do.
      const barrelHere = scan.imports.some((i) => {
        const b = COMPONENT.exec(i.source);
        return (
          b?.[1] === m[1] && (!b[2] || b[2].replace(/\.js$/, '') === 'index')
        );
      });
      if (imp.imported && barrelHere) continue;
      add(file, imp.line, symbol, component, rules.classFile);
    }
  }

  function auditMarkup(file, elements, registerIn) {
    for (const el of elements) {
      if (el.tag === 'feature-flags') {
        for (const a of el.attrs) {
          if (!V12_FLAG.test(a.name)) continue;
          const off = a.value === 'false' || a.dynamic;
          add(
            file,
            el.line,
            `<feature-flags>[${a.name}]`,
            'FeatureFlags',
            off ? rules.featureFlags.off : rules.featureFlags.on
          );
        }
        continue;
      }
      if (!el.tag.startsWith('cds-')) continue;
      const component = componentOf(el.tag);
      const tagRule = rules.elements.find((r) =>
        r.pattern ? new RegExp(r.pattern).test(el.tag) : r.tags.includes(el.tag)
      );
      const v12Tag = el.tag.replace(/^cds-preview-/, 'cds-');
      if (tagRule) {
        if (
          !tagRule.unlessAttribute ||
          !el.attrs.some(
            (a) => a.name.toLowerCase() === tagRule.unlessAttribute
          )
        )
          add(file, el.line, `<${el.tag}>`, component, {
            ...tagRule,
            note: tagRule.note?.replace('$1', v12Tag.replace(/^cds-/, '')),
          });
      } else if (removedTags.has(el.tag)) {
        add(file, el.line, `<${el.tag}>`, component, defaults.removedElement);
      }

      const element = v12.elements[v12Tag];
      if (isFormControl(v12Tag)) formControls.add(v12Tag);
      const changes = diff.elementChanges?.[el.tag] ?? {};
      for (const a of el.attrs) {
        const name =
          a.binding === '' || a.binding === '?' ? a.name.toLowerCase() : a.name;
        const attrRule = rules.attributes.find(
          (r) => r.attribute === name && r.tags.includes(el.tag)
        );
        const symbol = `<${el.tag}>[${a.binding}${name}]`;
        if (attrRule) add(file, el.line, symbol, component, attrRule);
        else if (
          a.binding !== '@' &&
          a.binding !== '.' &&
          element?.deprecatedAttributes?.includes(name)
        )
          add(file, el.line, symbol, component, defaults.deprecatedAttribute);
        else if (
          (a.binding === '' || a.binding === '?'
            ? changes.removedAttributes
            : a.binding === '.'
              ? changes.removedProperties
              : changes.removedEvents
          )?.includes(name)
        )
          add(file, el.line, symbol, component, defaults.removedMember);
      }

      // Registration: rendered, known to v12, and nothing imported registers it.
      if (element && !registered.has(v12Tag)) {
        const barrel = barrelFor(v12Tag);
        if (barrel && !registerIn)
          add(file, el.line, `register:<${v12Tag}>`, componentOf(v12Tag), {
            ...defaults.unregisteredInHtml,
            v12Doc: rules.register.v12Doc,
            note: defaults.unregisteredInHtml.note.replace(
              '<barrel>',
              `${PKG}/es/${barrel}`
            ),
          });
        else if (barrel)
          add(
            file,
            el.line,
            `register:<${v12Tag}>`,
            componentOf(v12Tag),
            {
              ...rules.register,
              note: rules.register.note.replace(
                '<barrel>',
                `${PKG}/es/${barrel}`
              ),
            },
            {
              registerIn,
              barrel: `${PKG}/es/${barrel}`,
            }
          );
      }
    }
  }

  function auditDetectors(file, code) {
    const lines = code.split('\n');
    lines.forEach((text, i) => {
      for (const d of rules.detectors) {
        const hit =
          d.detector === 'custom-elements-json'
            ? /custom-elements\.json/.test(text)
            : /addEventListener\(\s*['"]formdata['"]|@formdata=|\.onformdata\s*=/.test(
                text
              );
        if (hit) add(file, i + 1, d.symbol, 'WebComponents', d);
      }
    });
  }

  for (const file of jsFiles) {
    const scan = scans.get(file);
    auditImports(file, scan);
    auditMarkup(
      file,
      scan.templates.flatMap((t) => scanMarkup(t.text, t.line)),
      file
    );
    auditDetectors(file, read(file));
  }
  for (const file of htmlFiles) {
    const html = read(file);
    // Barrel imports for an HTML file's elements go into its module script.
    const script = moduleScripts(html)
      .map((src) =>
        src.startsWith('/')
          ? src.slice(1)
          : path.posix.join(path.posix.dirname(file), src)
      )
      .find((f) => scans.has(f));
    auditMarkup(file, scanMarkup(html), script ?? null);
    auditDetectors(file, html);
  }
  return {
    formControls: [...formControls].sort(),
    barrels: [...barrelsImported].sort(),
  };
}
