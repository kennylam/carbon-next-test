#!/usr/bin/env node
/**
 * Generates the skill's API data: what v11 `latest` and v12's newest
 * prerelease expose, and how they differ.
 *
 *   node migration/scripts/refresh-data.mjs
 *   node migration/scripts/refresh-data.mjs --v12-tag v12-alpha   # override the v12 dist-tag
 *
 * Writes migration/skills/carbon-v12-migration/data/:
 *   versions.json                resolved versions per side
 *   api/{v11,v12}/<package>.json normalized API per package
 *   diff/<package>.json          removed/added/deprecated between the two
 * and SKILL.md's `metadata.built-for` (the v12 versions the data describes).
 *
 * v12 resolves `v12-beta`, falling back to `v12-alpha` until a beta exists.
 * Never the bare `beta` tag: `@carbon/react@beta` is 0.1.0.
 */
import { execFileSync } from 'node:child_process';
import fsSync from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { readApi } from '../../tests/contract/src/api.js';
import { writeBuiltFor } from '../skills/carbon-v12-migration/scripts/lib/data.mjs';
import { fetchJson, migrationRoot, toJson, writeIfChanged } from './lib.mjs';

const { values } = parseArgs({
  options: { 'v12-tag': { type: 'string' } },
});

const dataDir = path.join(
  migrationRoot,
  'skills',
  'carbon-v12-migration',
  'data'
);
const cacheDir = path.join(migrationRoot, '.cache', 'data');

/**
 * Packages to inventory. `kinds` say what to read:
 *  react-components  exports + propTypes (props and deprecated props)
 *  custom-elements   tags, attributes, properties, events, slots, deprecation
 *  js                export names
 *  scss              Sass modules a consumer can `@use`
 *  theme-tokens      token names from the white theme
 *  scss-config       variables a consumer can configure (`$name: … !default`)
 *  motion-values     duration and easing values
 */
const PACKAGES = {
  '@carbon/react': ['react-components', 'scss'],
  '@carbon/web-components': ['custom-elements'],
  '@carbon/styles': ['scss', 'scss-config'],
  '@carbon/themes': ['theme-tokens'],
  '@carbon/layout': ['js'],
  '@carbon/motion': ['js', 'motion-values'],
  '@carbon/type': ['js'],
  '@carbon/icons-react': ['js'],
};

const V12_TAGS = values['v12-tag']
  ? [values['v12-tag']]
  : ['v12-beta', 'v12-alpha'];

/** One npm install per side, so packages resolve each other like a consumer's. */
function install(side, set) {
  const prefix = path.join(cacheDir, side);
  const manifest = toJson({
    private: true,
    dependencies: Object.fromEntries(Object.entries(set).sort()),
  });
  const manifestPath = path.join(prefix, 'package.json');
  const current = fsSync.existsSync(manifestPath)
    ? fsSync.readFileSync(manifestPath, 'utf8')
    : null;
  if (current !== manifest) {
    fsSync.rmSync(prefix, { recursive: true, force: true });
    fsSync.mkdirSync(prefix, { recursive: true });
    fsSync.writeFileSync(manifestPath, manifest);
    execFileSync(
      'npm',
      [
        'install',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--loglevel=error',
      ],
      { cwd: prefix, stdio: 'inherit' }
    );
  }
  return prefix;
}

function readKind(dir, name, kind, prefix) {
  switch (kind) {
    case 'js':
      return { exports: readApi(dir, 'js').sort() };
    case 'scss':
      return { scssModules: readApi(dir, 'scss').sort() };
    case 'react-components':
      return evalInPrefix(prefix, REACT_COMPONENTS(name));
    case 'theme-tokens':
      return evalInPrefix(prefix, THEME_TOKENS(name));
    case 'custom-elements':
      return customElements(dir);
    case 'scss-config':
      return { scssConfig: scssConfig(dir) };
    case 'motion-values':
      return evalInPrefix(prefix, MOTION_VALUES(name));
    default:
      throw new Error(`Unknown kind ${kind}`);
  }
}

function evalInPrefix(prefix, script) {
  const output = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', script],
    {
      cwd: prefix,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  return JSON.parse(output);
}

/**
 * Props come from propTypes. Carbon marks deprecations two ways:
 * `deprecate(propType, message)` (the whole prop) and
 * `deprecateValuesWithin(propType, allowed, map)` (some values only). Both
 * warn the first time they see a value, so each validator is called once
 * with a probe value and the warning it emits is captured: "is a deprecated
 * value" means deprecated values, any other deprecation warning means a
 * deprecated prop, with its message.
 */
const REACT_COMPONENTS = (name) => `
const mod = await import(${JSON.stringify(name)});
const components = {};
const captured = [];
for (const level of ['error', 'warn']) console[level] = (...args) => captured.push(args.map(String).join(' '));
for (const [exportName, value] of Object.entries(mod)) {
  const target = value?.propTypes ? value : value?.render?.propTypes ? value.render : value?.type?.propTypes ? value.type : null;
  if (!target) continue;
  const props = [], deprecatedProps = [], deprecatedValues = [], messages = {};
  for (const [prop, validator] of Object.entries(target.propTypes)) {
    props.push(prop);
    if (typeof validator !== 'function') continue;
    captured.length = 0;
    try {
      validator({ [prop]: '__probe__' }, prop, 'Probe' + exportName, 'prop', prop, 'SECRET_DO_NOT_PASS_THIS_OR_YOU_WILL_BE_FIRED');
    } catch {}
    const warning = captured.find((m) => /deprecat|will be removed/i.test(m));
    if (warning && /is a deprecated value/.test(warning)) deprecatedValues.push(prop);
    else if (warning) {
      deprecatedProps.push(prop);
      messages[prop] = warning.replace(/^Warning: /, '').replace(/\\s+/g, ' ').trim();
    } else if (validator.name === 'checker') deprecatedProps.push(prop);
  }
  components[exportName] = {
    props: props.sort(),
    ...(deprecatedProps.length ? { deprecatedProps: deprecatedProps.sort(), deprecationMessages: messages } : {}),
    ...(deprecatedValues.length ? { deprecatedValues: deprecatedValues.sort() } : {}),
  };
}
const exports = Object.keys(mod).filter((key) => key !== 'default').sort();
console.log(JSON.stringify({ exports, components }));
`;

const THEME_TOKENS = (name) => `
const mod = await import(${JSON.stringify(name)});
const theme = mod.white ?? mod.themes?.white;
console.log(JSON.stringify({ exports: Object.keys(mod).filter((k) => k !== 'default').sort(), tokens: Object.keys(theme ?? {}).sort() }));
`;

/**
 * Every `$name: … !default` in the package's Sass, including the ones in
 * `@forward … with (…)` lists: the variables `@use … with (…)` can set.
 * One set per package, not per module.
 */
function scssConfig(dir) {
  const names = new Set();
  const walk = (d) => {
    for (const e of fsSync.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.scss')) {
        const code = fsSync
          .readFileSync(p, 'utf8')
          .replace(/\/\*[^]*?\*\//g, '')
          .replace(/\/\/.*$/gm, '');
        for (const m of code.matchAll(
          /\$([\w-]+)\s*:((?!\$[\w-]+\s*:)[^;])*?!default/g
        ))
          names.add(m[1]);
      }
    }
  };
  walk(path.join(dir, 'scss'));
  return [...names].sort();
}

/** Duration tokens (`durationModerate02`, v10 aliases like `moderate02`) and easing curves. */
const MOTION_VALUES = (name) => `
const mod = await import(${JSON.stringify(name)});
const m = mod.default ?? mod;
const durations = {};
for (const [k, v] of Object.entries(m))
  if (typeof v === 'string' && /^(duration)?(fast|moderate|slow)\\d+$/i.test(k)) durations[k] = v;
console.log(JSON.stringify({ motionValues: { durations, easings: m.easings ?? {} } }));
`;

const LIT_STATICS = new Set([
  'styles',
  'shadowRootOptions',
  'properties',
  'elementProperties',
  'elementStyles',
]);

/** Normalizes both the v11 (WCA `tags`) and v12 (CEM `modules`) manifests. */
function customElements(dir) {
  const manifest = JSON.parse(
    fsSync.readFileSync(path.join(dir, 'custom-elements.json'), 'utf8')
  );
  const elements = {};
  const isDeprecated = (entry) =>
    entry.deprecated !== undefined && entry.deprecated !== false
      ? true
      : /@deprecated|\bdeprecated\b/i.test(entry.description ?? '');
  const names = (list, field = 'name') =>
    (list ?? [])
      .filter((item) => item[field] !== undefined)
      .map((item) => item[field])
      .sort();
  const deprecatedNames = (list) =>
    (list ?? [])
      .filter(isDeprecated)
      .map((item) => item.name)
      .sort();

  const add = (tag, decl) => {
    if (
      !tag?.includes('-') ||
      /(__tests__|stories|_story-assets|examples)/.test(decl.path ?? '')
    )
      return;
    const attributes = decl.attributes ?? [];
    const properties = (decl.members ?? decl.properties ?? []).filter(
      (member) =>
        (member.kind ?? 'field') === 'field' &&
        member.privacy !== 'private' &&
        member.privacy !== 'protected' &&
        !member.static &&
        // Lit statics; the v11 (WCA) manifest lists them as instance members.
        !LIT_STATICS.has(member.name) &&
        // Static constants (TRIGGER_KEYS, FLOATING_MENU); WCA can't mark statics.
        !/^[A-Z][A-Z0-9_]+$/.test(member.name)
    );
    const entry = {
      attributes: [
        ...new Set(names(attributes).map((n) => n.toLowerCase())),
      ].sort(),
      properties: [...new Set(names(properties))].sort(),
      events: [...new Set(names(decl.events))].sort(),
      slots: [
        ...new Set(names(decl.slots).map((n) => n || '(default)')),
      ].sort(),
    };
    if (isDeprecated(decl)) entry.deprecated = true;
    const deprecatedAttributes = deprecatedNames(attributes);
    if (deprecatedAttributes.length)
      entry.deprecatedAttributes = deprecatedAttributes.map((n) =>
        n.toLowerCase()
      );
    const deprecatedProperties = deprecatedNames(properties);
    if (deprecatedProperties.length)
      entry.deprecatedProperties = deprecatedProperties;
    elements[tag] = entry;
  };

  if (Array.isArray(manifest.modules)) {
    for (const mod of manifest.modules) {
      for (const decl of mod.declarations ?? []) {
        if (decl.tagName) add(decl.tagName, { ...decl, path: mod.path });
      }
    }
  } else {
    for (const tag of manifest.tags ?? []) add(tag.name, tag);
  }
  // The manifest isn't the full list (v11's WCA manifest omits e.g.
  // cds-button-skeleton). Elements are what the package registers; the
  // manifest adds the detail. Registered but unlisted elements are marked, so
  // their empty attribute lists aren't read as changes.
  const registered = registeredTags(path.join(dir, 'es'));
  for (const tag of registered)
    elements[tag] ??= {
      attributes: [],
      properties: [],
      events: [],
      slots: [],
      unlisted: true,
    };
  for (const tag of Object.keys(elements))
    if (!registered.has(tag)) delete elements[tag];
  const barrelInfo = barrels(path.join(dir, 'es'));
  return {
    esModules: esModules(path.join(dir, 'es')),
    barrels: barrelInfo.tags,
    barrelTestNeeds: barrelInfo.testNeeds,
    manifestFormat: Array.isArray(manifest.modules)
      ? 'custom-elements-manifest'
      : 'web-component-analyzer',
    elements: Object.fromEntries(
      Object.entries(elements).sort(([a], [b]) => a.localeCompare(b))
    ),
  };
}

/** Importable es/ files (no stories, maps or type declarations). */
function esModules(esDir) {
  const out = [];
  const walk = (d) => {
    for (const e of fsSync.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (!/^(__stories__|__tests__|stories|_virtual)$/.test(e.name)) walk(p);
      } else if (e.name.endsWith('.js') && !/story|stories/.test(e.name))
        out.push(path.relative(esDir, p).split(path.sep).join('/'));
    }
  };
  walk(esDir);
  return out.sort();
}

/**
 * Which tags each component barrel (components/<name>/index.js) registers when
 * imported: the classes it passes to defineCustomElement (v3), or the class
 * files it imports, which register themselves (v2); plus whatever the barrels
 * and class files it imports register in turn.
 *
 * testNeeds: per barrel, what its module graph needs that jsdom tests lack,
 * only for barrels that need something: `globals` (browser APIs jsdom doesn't
 * implement) and `extensionless` (bare imports without a file extension, which
 * Node's ESM resolver, and so Vitest's, rejects for packages without
 * `exports`).
 */
const JSDOM_MISSING = ['ResizeObserver', 'IntersectionObserver'];
function barrels(esDir) {
  const tagOf = new Map(); // file -> tag it defines
  const importsOf = new Map(); // file -> imported files
  const needsOf = new Map(); // file -> { globals, extensionless }
  // A subpath import without an extension into a package without `exports`.
  const nodeModules = path.resolve(esDir, '..', '..', '..');
  const noExports = new Map();
  const extensionless = (spec) => {
    const m = /^((?:@[^/]+\/)?[^/@.][^/]*)\/(.+)$/.exec(spec);
    if (!m || /\.[cm]?js$|\.json$/.test(m[2])) return false;
    if (!noExports.has(m[1])) {
      const pkg = path.join(nodeModules, m[1], 'package.json');
      noExports.set(
        m[1],
        fsSync.existsSync(pkg) &&
          !JSON.parse(fsSync.readFileSync(pkg, 'utf8')).exports
      );
    }
    return noExports.get(m[1]);
  };
  const read = (file) => {
    if (importsOf.has(file)) return;
    const p = path.join(esDir, file);
    if (!fsSync.existsSync(p)) return importsOf.set(file, []);
    const code = fsSync.readFileSync(p, 'utf8');
    const tag =
      /(?:carbonElement\(\s*|\bis\s*=\s*)[`'"]([a-z][a-z0-9]*-[a-z0-9-]+)[`'"]/.exec(
        code
      )?.[1];
    if (tag) tagOf.set(file, tag);
    const specs = [
      ...code.matchAll(
        /(?:^|\n)\s*import\s+(?:[^'";]*?\s+from\s+)?["']([^"']+)["']/g
      ),
    ].map((m) => m[1]);
    needsOf.set(file, {
      globals: JSDOM_MISSING.filter((g) => new RegExp(`\\b${g}\\b`).test(code)),
      extensionless: specs.filter(extensionless),
    });
    const deps = specs
      .filter((s) => s.startsWith('.'))
      .map((s) =>
        path.posix.normalize(path.posix.join(path.posix.dirname(file), s))
      );
    importsOf.set(file, deps);
    deps.forEach(read);
  };
  const registers = (file, seen = new Set()) => {
    if (seen.has(file)) return [];
    seen.add(file);
    return [
      ...(tagOf.has(file) ? [tagOf.get(file)] : []),
      ...(importsOf.get(file) ?? []).flatMap((d) => registers(d, seen)),
    ];
  };
  const needs = (file, seen = new Set()) => {
    if (seen.has(file)) return [];
    seen.add(file);
    return [
      needsOf.get(file) ?? { globals: [], extensionless: [] },
      ...(importsOf.get(file) ?? []).flatMap((d) => needs(d, seen)),
    ];
  };
  const testNeeds = {};
  const recordNeeds = (file) => {
    const all = needs(file);
    const globals = [...new Set(all.flatMap((n) => n.globals))].sort();
    const extensionless = [
      ...new Set(all.flatMap((n) => n.extensionless)),
    ].sort();
    if (globals.length || extensionless.length)
      testNeeds[file] = {
        ...(globals.length ? { globals } : {}),
        ...(extensionless.length ? { extensionless } : {}),
      };
  };
  const out = {};
  // The package entry (es/index.js): what importing the package root registers.
  if (fsSync.existsSync(path.join(esDir, 'index.js'))) {
    read('index.js');
    out['index.js'] = [...new Set(registers('index.js'))].sort();
    recordNeeds('index.js');
  }
  const components = path.join(esDir, 'components');
  for (const name of fsSync.readdirSync(components).sort()) {
    const file = `components/${name}/index.js`;
    if (!fsSync.existsSync(path.join(esDir, file))) continue;
    read(file);
    out[file] = [...new Set(registers(file))].sort();
    recordNeeds(file);
  }
  return { tags: out, testNeeds };
}

/** Tags registered in es/: carbonElement(`tag`) / customElement('tag') (v2), this.is = `tag` (v3). */
function registeredTags(esDir) {
  const tags = new Set();
  const walk = (d) => {
    for (const e of fsSync.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.js'))
        for (const m of fsSync
          .readFileSync(p, 'utf8')
          .matchAll(
            /(?:(?:carbonElement|customElement)\(\s*|\bis\s*=\s*)[`'"]([a-z][a-z0-9]*-[a-z0-9-]+)[`'"]/g
          ))
          if (m[1].startsWith('cds-')) tags.add(m[1]);
    }
  };
  walk(esDir);
  return tags;
}

function diffList(before = [], after = []) {
  const a = new Set(before);
  const b = new Set(after);
  return {
    removed: [...a].filter((x) => !b.has(x)).sort(),
    added: [...b].filter((x) => !a.has(x)).sort(),
  };
}

function diffPackage(v11, v12) {
  const diff = { package: v11.package, from: v11.version, to: v12.version };
  for (const field of [
    'exports',
    'scssModules',
    'tokens',
    'scssConfig',
    'esModules',
  ]) {
    if (v11[field] || v12[field])
      diff[field] = diffList(v11[field], v12[field]);
  }
  if (v11.components || v12.components) {
    diff.components = {};
    for (const name of new Set([
      ...Object.keys(v11.components ?? {}),
      ...Object.keys(v12.components ?? {}),
    ])) {
      const before = v11.components?.[name];
      const after = v12.components?.[name];
      if (!before || !after) continue; // whole-component changes are in `exports`
      const props = diffList(before.props, after.props);
      const entry = {};
      if (props.removed.length) entry.removedProps = props.removed;
      if (props.added.length) entry.addedProps = props.added;
      if (before.deprecatedProps)
        entry.deprecatedInV11 = before.deprecatedProps;
      if (after.deprecatedProps) entry.deprecatedInV12 = after.deprecatedProps;
      const messages = {
        ...before.deprecationMessages,
        ...after.deprecationMessages,
      };
      if (Object.keys(messages).length) entry.deprecationMessages = messages;
      if (before.deprecatedValues)
        entry.deprecatedValuesInV11 = before.deprecatedValues;
      if (Object.keys(entry).length) diff.components[name] = entry;
    }
  }
  if (v11.motionValues || v12.motionValues) {
    const changed = (a = {}, b = {}) =>
      Object.fromEntries(
        Object.keys(a)
          .filter((k) => k in b && a[k] !== b[k])
          .sort()
          .map((k) => [k, { v11: a[k], v12: b[k] }])
      );
    const flat = (easings = {}) =>
      Object.fromEntries(
        Object.entries(easings).flatMap(([curve, modes]) =>
          Object.entries(modes).map(([mode, v]) => [`${curve}.${mode}`, v])
        )
      );
    diff.motionValues = {
      durations: changed(
        v11.motionValues?.durations,
        v12.motionValues?.durations
      ),
      easings: changed(
        flat(v11.motionValues?.easings),
        flat(v12.motionValues?.easings)
      ),
    };
  }
  if (v11.elements || v12.elements) {
    diff.elements = diffList(
      Object.keys(v11.elements ?? {}),
      Object.keys(v12.elements ?? {})
    );
    diff.elementChanges = {};
    for (const tag of Object.keys(v11.elements ?? {})) {
      const before = v11.elements[tag];
      const after = v12.elements?.[tag];
      if (!after || before.unlisted || after.unlisted) continue;
      const entry = {};
      for (const field of ['attributes', 'properties', 'events', 'slots']) {
        const d = diffList(before[field], after[field]);
        if (d.removed.length) entry[`removed${cap(field)}`] = d.removed;
        if (d.added.length) entry[`added${cap(field)}`] = d.added;
      }
      if (before.deprecated) entry.deprecatedInV11 = true;
      if (after.deprecated) entry.deprecatedInV12 = true;
      if (before.deprecatedAttributes)
        entry.deprecatedAttributesInV11 = before.deprecatedAttributes;
      if (after.deprecatedAttributes)
        entry.deprecatedAttributesInV12 = after.deprecatedAttributes;
      if (Object.keys(entry).length) diff.elementChanges[tag] = entry;
    }
  }
  return diff;
}

function summarize(diff) {
  const parts = [];
  for (const field of [
    'exports',
    'scssModules',
    'tokens',
    'scssConfig',
    'elements',
  ]) {
    if (diff[field])
      parts.push(
        `${field} -${diff[field].removed.length} +${diff[field].added.length}`
      );
  }
  if (diff.components)
    parts.push(
      `${Object.keys(diff.components).length} components with prop changes/deprecations`
    );
  if (diff.motionValues)
    parts.push(
      `motion values changed: ${Object.keys(diff.motionValues.durations).length} durations, ${Object.keys(diff.motionValues.easings).length} easings`
    );
  if (diff.elementChanges)
    parts.push(`${Object.keys(diff.elementChanges).length} elements changed`);
  return parts.join(', ');
}

function slug(name) {
  return name.replace(/^@carbon\//, '');
}

function cap(word) {
  return word[0].toUpperCase() + word.slice(1);
}

async function main() {
  const versions = { v11: {}, v12: {} };
  for (const name of Object.keys(PACKAGES)) {
    const { 'dist-tags': tags } = await fetchJson(
      `https://registry.npmjs.org/${name.replace('/', '%2f')}`
    );
    versions.v11[name] = tags.latest;
    const v12Tag = V12_TAGS.find((tag) => tags[tag]);
    if (!v12Tag) {
      throw new Error(
        `${name} has none of the dist-tags ${V12_TAGS.join(', ')}`
      );
    }
    versions.v12[name] = tags[v12Tag];
    versions.v12Tag ??= v12Tag;
  }
  await writeIfChanged(path.join(dataDir, 'versions.json'), toJson(versions));
  if (writeBuiltFor(versions))
    console.log('SKILL.md metadata.built-for updated');

  const apis = { v11: {}, v12: {} };
  for (const side of ['v11', 'v12']) {
    const prefix = install(side, versions[side]);
    for (const [name, kinds] of Object.entries(PACKAGES)) {
      const dir = path.join(prefix, 'node_modules', name);
      const api = { package: name, version: versions[side][name] };
      for (const kind of kinds) {
        Object.assign(api, readKind(dir, name, kind, prefix));
      }
      apis[side][name] = api;
      await writeIfChanged(
        path.join(dataDir, 'api', side, `${slug(name)}.json`),
        toJson(api)
      );
    }
    console.log(
      `${side}: ${Object.entries(versions[side])
        .map(([n, v]) => `${n}@${v}`)
        .join(', ')}`
    );
  }

  for (const name of Object.keys(PACKAGES)) {
    const diff = diffPackage(apis.v11[name], apis.v12[name]);
    await writeIfChanged(
      path.join(dataDir, 'diff', `${slug(name)}.json`),
      toJson(diff)
    );
    console.log(`${name}: ${summarize(diff)}`);
  }
}

await main();
