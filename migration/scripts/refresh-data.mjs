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
 *
 * v12 resolves `v12-beta`, falling back to `v12-alpha` until a beta exists.
 * Never the bare `beta` tag: `@carbon/react@beta` is 0.1.0.
 */
import { execFileSync } from 'node:child_process';
import fsSync from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { readApi } from '../../tests/contract/src/api.js';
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
 */
const PACKAGES = {
  '@carbon/react': ['react-components', 'scss'],
  '@carbon/web-components': ['custom-elements'],
  '@carbon/styles': ['scss'],
  '@carbon/themes': ['theme-tokens'],
  '@carbon/layout': ['js'],
  '@carbon/motion': ['js'],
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
  return {
    manifestFormat: Array.isArray(manifest.modules)
      ? 'custom-elements-manifest'
      : 'web-component-analyzer',
    elements: Object.fromEntries(
      Object.entries(elements).sort(([a], [b]) => a.localeCompare(b))
    ),
  };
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
  for (const field of ['exports', 'scssModules', 'tokens']) {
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
  if (v11.elements || v12.elements) {
    diff.elements = diffList(
      Object.keys(v11.elements ?? {}),
      Object.keys(v12.elements ?? {})
    );
    diff.elementChanges = {};
    for (const tag of Object.keys(v11.elements ?? {})) {
      const before = v11.elements[tag];
      const after = v12.elements?.[tag];
      if (!after) continue;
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
  for (const field of ['exports', 'scssModules', 'tokens', 'elements']) {
    if (diff[field])
      parts.push(
        `${field} -${diff[field].removed.length} +${diff[field].added.length}`
      );
  }
  if (diff.components)
    parts.push(
      `${Object.keys(diff.components).length} components with prop changes/deprecations`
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
