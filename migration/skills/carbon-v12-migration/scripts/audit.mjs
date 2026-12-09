#!/usr/bin/env node
/**
 * Audits a v11 app for the v12 migration. Read-only.
 *
 *   node audit.mjs <app-dir> [--components Button,OverflowMenu] [--paths src/billing,src/shared] [--out audit.json]
 *
 * Finds what the app uses from @carbon/react and Carbon Sass, classifies each
 * use with data/rules.json and data/diff/*.json (codemod, blocked, no-change,
 * not-covered; see references/outcomes.md), and works out which tests break
 * or can't see a change (test gaps). Prints JSON to stdout unless --out is given.
 *
 * Scope: @carbon/react and its Sass (@carbon/react/scss, @carbon/styles),
 * @carbon/web-components, and @carbon/ibm-products (lib/ibm-products-audit.mjs).
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  applyClassMap,
  loadData,
  removedScssModules,
  testClassMap,
} from './lib/data.mjs';
import { JS_EXT, listSourceFiles, resolveRelative } from './lib/files.mjs';
import { isTestFile, loadTypeScript, scanJs } from './lib/js.mjs';
import { scanScss } from './lib/scss.mjs';
import { auditWebComponents } from './lib/wc-audit.mjs';
import { auditIbmProducts } from './lib/ibm-products-audit.mjs';

const require = createRequire(import.meta.url);
/** The transform's own table decides what it covers. */
const deprecatedProps = require('../codemods/transforms/v12-deprecated-props.js');
const featureFlags = require('../codemods/transforms/v12-feature-flags.js');

const REACT = '@carbon/react';
const STYLE_PACKAGES = ['@carbon/react', '@carbon/styles'];
const LABEL_PROPS = new Set(['labelText', 'titleText', 'legendText', 'label']);
const INTERACTIVE =
  /<(a|button|Link|Button|IconButton|Toggletip|ToggletipButton|Tooltip)\b/;
const EMPTY_CHILDREN = new Set([
  '',
  "{''}",
  '{""}',
  '{" "}',
  "{' '}",
  '{null}',
]);

const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const pascal = (kebab) =>
  kebab.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase());

/** A rule with `$prop` in its remedy options replaced by the prop's name. */
function withProp(rule, prop) {
  if (!rule?.remedies?.some((r) => r.options)) return rule;
  return {
    ...rule,
    remedies: rule.remedies.map((r) =>
      r.options
        ? {
            ...r,
            options: Object.fromEntries(
              Object.entries(r.options).map(([k, v]) => [
                k,
                v === '$prop' ? prop : v,
              ])
            ),
          }
        : r
    ),
  };
}

/** Fields copied from a rule onto a finding. */
function fromRule(rule) {
  const out = {};
  for (const key of [
    'outcome',
    'codemod',
    'codemodAlso',
    'codemodOptions',
    'v12Doc',
    'note',
    'reason',
    'remedies',
    'testImpact',
    'persists',
    'testPatterns',
    'testReason',
    'testSuggestion',
  ])
    if (rule[key] !== undefined) out[key] = rule[key];
  return out;
}

export async function audit(targetDir, { components, paths } = {}) {
  const root = path.resolve(targetDir);
  loadTypeScript(root);
  const data = loadData();
  const { rules } = data;
  const reactDiff = data.diff.react;
  const removedExports = new Set(reactDiff.exports?.removed ?? []);
  const removedModules = removedScssModules(data);
  const scssConfig = {
    v11: new Set(data.api.v11.styles.scssConfig ?? []),
    v12: new Set(data.api.v12.styles.scssConfig ?? []),
  };
  const motionValues = data.diff.motion.motionValues ?? {};

  const files = listSourceFiles(root);
  const fileSet = new Set(files);
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

  // Custom $prefix, if the app configures one.
  let prefix = 'cds';
  for (const f of files.filter((f) => f.endsWith('.scss'))) {
    const m = /\$prefix\s*:\s*['"]?([\w-]+)['"]?/.exec(read(f));
    if (m) prefix = m[1];
  }

  const findings = new Map();
  function add(file, line, symbol, component, rule, extra = {}) {
    const finding = {
      file,
      line,
      symbol,
      component,
      ...fromRule(rule),
      ...extra,
    };
    const key = `${file}\0${symbol}\0${finding.outcome}`;
    const existing = findings.get(key);
    if (existing) {
      existing.lines = [
        ...new Set([...(existing.lines ?? [existing.line]), line]),
      ];
      existing.identifiers = [
        ...new Set([
          ...(existing.identifiers ?? []),
          ...(extra.identifiers ?? []),
        ]),
      ];
      return;
    }
    findings.set(key, finding);
  }

  const scans = new Map(); // JS file -> scan
  const tests = []; // { file, scan }

  for (const file of files) {
    if (JS_EXT.test(file)) {
      const scan = scanJs(file, read(file));
      scans.set(file, scan);
      if (isTestFile(file)) {
        tests.push({ file, scan });
        continue;
      }
      auditJs(file, scan);
    } else if (file.endsWith('.scss') || file.endsWith('.css')) {
      auditStyles(file, scanScss(read(file), { prefix }));
    }
  }

  function auditJs(file, scan) {
    const carbon = new Map(); // local -> imported name
    for (const imp of scan.imports) {
      if (imp.source !== REACT || !imp.local) continue;
      carbon.set(imp.local, imp.imported);
      if (removedExports.has(imp.imported)) {
        const rule =
          rules.react.imports.find((r) => r.names.includes(imp.imported)) ??
          rules.defaults.removedExport;
        add(
          file,
          imp.line,
          `import:${REACT}#${imp.imported}`,
          imp.imported,
          rule
        );
      }
    }
    const listSelection = scan.elements.some(
      (e) =>
        carbon.get(e.local) === 'StructuredListWrapper' &&
        e.attrs.some((a) => a.name === 'selection')
    );

    const flagRule = (id) =>
      rules.react.detectors.find((d) => d.detector === id);
    for (const call of scan.calls) {
      if (
        carbon.get(call.callee) !== 'useFeatureFlag' ||
        !featureFlags.isV12Flag(call.arg)
      )
        continue;
      add(
        file,
        call.line,
        `useFeatureFlag(${call.arg})`,
        'FeatureFlags',
        flagRule('v12-flag-check')
      );
    }
    // A v12 flag on <FeatureFlags>, in flags={{…}} or as an enableV12* prop.
    function v12Flags(file, el) {
      const flag = (name, stat, line) => {
        if (!featureFlags.isV12Flag(name)) return;
        const rule =
          stat.literal === true
            ? flagRule('v12-flag-on')
            : name === featureFlags.RELEASE
              ? flagRule('v12-release-off')
              : flagRule('v12-flag-off');
        add(
          file,
          line,
          `FeatureFlags[${name}]`,
          'FeatureFlags',
          withProp(rule, name)
        );
      };
      for (const attr of el.attrs) {
        if (attr.name === 'flags')
          for (const e of attr.entries ?? []) flag(e.key, e.static, e.line);
        else if (/^enable[A-Z]/.test(attr.name))
          flag(featureFlags.flagOfProp(attr.name), attr.static, attr.line);
      }
    }

    for (const el of scan.elements) {
      const component = carbon.get(el.local);
      if (!component || el.member) continue;

      if (component === 'FeatureFlags') v12Flags(file, el);

      for (const rule of rules.react.elements)
        if (rule.components.includes(component))
          add(file, el.line, component, component, rule);

      const info = reactDiff.components?.[component] ?? {};
      const deprecated = new Set(info.deprecatedInV11 ?? []);
      const deprecatedValues = new Set(info.deprecatedValuesInV11 ?? []);
      const elInfo = {
        attrs: el.attrs,
        hasChildren: !el.selfClosing && el.childrenText !== '',
      };
      for (const attr of el.attrs) {
        const specific = rules.react.props.find(
          (r) =>
            Array.isArray(r.components) &&
            r.components.includes(component) &&
            r.props.includes(attr.name)
        );
        const generic =
          !specific && deprecated.has(attr.name)
            ? rules.react.props.find(
                (r) => r.components === '*' && r.props.includes(attr.name)
              )
            : null;
        if (
          !specific &&
          deprecatedValues.has(attr.name) &&
          attr.static.literal !== undefined &&
          !attr.static.bare
        ) {
          const literal = String(attr.static.literal);
          const r = rules.react.values.find(
            (v) =>
              (v.components === '*' || v.components.includes(component)) &&
              v.props.includes(attr.name) &&
              new RegExp(v.pattern).test(literal)
          );
          if (r) {
            const covered =
              r.codemod !== 'v12-deprecated-props' ||
              deprecatedProps.covers(component, attr.name, attr.static, elInfo);
            add(
              file,
              attr.line,
              `${component}[${attr.name}="${literal}"]`,
              component,
              covered
                ? r
                : {
                    outcome: 'no-change',
                    note: 'Deprecated value; v12 still maps it at run time.',
                  }
            );
          }
        }
        const message = info.deprecationMessages?.[attr.name];
        const tableCovers =
          !specific &&
          !generic &&
          deprecated.has(attr.name) &&
          deprecatedProps.covers(component, attr.name, attr.static, elInfo);
        const rule =
          specific ??
          generic ??
          (tableCovers
            ? {
                outcome: 'codemod',
                codemod: 'v12-deprecated-props',
                note: message ?? 'Replaced as its deprecation says.',
              }
            : deprecated.has(attr.name)
              ? {
                  ...rules.defaults.deprecatedProp,
                  note: [rules.defaults.deprecatedProp.note, message]
                    .filter(Boolean)
                    .join(' '),
                }
              : null);
        if (rule)
          add(
            file,
            attr.line,
            rule.symbol ?? `${component}[${attr.name}]`,
            rule.component ?? component,
            withProp(rule, attr.name),
            {
              identifiers: attr.identifier ? [attr.identifier] : [],
            }
          );

        if (
          LABEL_PROPS.has(attr.name) &&
          attr.jsx &&
          INTERACTIVE.test(attr.value ?? '')
        ) {
          const r = rules.react.detectors.find(
            (d) => d.detector === 'interactive-label-content'
          );
          add(file, attr.line, `${component}[${attr.name}]`, component, r);
        }
        if (attr.name === 'decorator' || attr.name === 'slug') {
          const r = rules.react.detectors.find(
            (d) => d.detector === 'decorator-placement'
          );
          add(file, attr.line, `${component}[decorator]`, component, r);
        }
      }

      if (
        listSelection &&
        component === 'StructuredListCell' &&
        el.attrs.some((a) => a.name === 'head') &&
        (el.selfClosing || EMPTY_CHILDREN.has(el.childrenText))
      ) {
        const r = rules.react.detectors.find(
          (d) => d.detector === 'selection-head-placeholder-cell'
        );
        add(file, el.line, r.symbol, 'StructuredList', r);
      }
    }
  }

  function auditStyles(file, scan) {
    for (const load of scan.loads) {
      const url = load.url.replace(/^~/, '');
      const pkg = STYLE_PACKAGES.find(
        (p) => url === p || url.startsWith(`${p}/`)
      );
      if (!pkg) continue;
      // with (…): still configurable in v12, or gone.
      for (const v of load.config ?? []) {
        const rule = scssConfig.v12.has(v.name)
          ? rules.defaults.scssConfig
          : scssConfig.v11.has(v.name)
            ? rules.defaults.removedScssConfig
            : null;
        if (rule)
          add(
            file,
            v.line,
            `scss-config:$` + v.name,
            pascal(url.split('/').pop().replace(/^_/, '')),
            rule
          );
      }
      if (url === pkg) continue;
      const sub = url
        .slice(pkg.length + 1)
        .replace(/\/_([^/]+)$/, '/$1')
        .replace(/\.s?css$/, '');
      if (!removedModules[pkg].has(sub)) continue;
      const rule =
        rules.styles.modules.find((r) => r.modules.includes(sub)) ??
        rules.defaults.removedModule;
      add(file, load.line, `scss:${url}`, pascal(sub.split('/').pop()), {
        ...rule,
        note: rule.note?.replace('<package>', pkg),
      });
    }

    // Motion tokens whose values change, when the file loads Carbon motion.
    const loadsMotion = scan.loads.some((l) =>
      /^@carbon\/(motion(\/|$)|(styles|react)(\/scss\/_?motion(\.scss)?)?$)/.test(
        l.url.replace(/^~/, '')
      )
    );
    for (const use of loadsMotion ? scan.motion : []) {
      const camel = use.token.replace(/-(\w)/g, (_, c) => c.toUpperCase());
      const change =
        use.kind === 'duration'
          ? motionValues.durations?.[camel]
          : use.curve
            ? motionValues.easings?.[`${use.curve}.${use.mode}`]
            : null;
      if (use.kind !== 'easings' && !change) continue;
      const rule = rules.styles.motion.find((r) => r.kind === use.kind);
      const fill = (s) =>
        s
          ?.replaceAll(
            '<token>',
            use.curve
              ? `${use.curve}/${use.mode}`
              : use.kind === 'duration'
                ? '$' + use.token
                : use.token
          )
          .replaceAll('<v11>', change?.v11)
          .replaceAll('<v12>', change?.v12);
      add(
        file,
        use.line,
        use.kind === 'duration'
          ? 'token:$' + use.token
          : use.kind === 'easings'
            ? 'token:$easings'
            : use.token,
        'Motion',
        {
          ...rule,
          note: fill(change || !rule.noteAny ? rule.note : rule.noteAny),
        }
      );
    }

    for (const block of scan.rules) {
      if (!block.declarations.length || !block.carbonClasses.length) continue;
      const subjects = new Set(
        block.selector
          .split(',')
          .map(
            (part) =>
              [
                ...part.matchAll(new RegExp(`\\.(${prefix}--[\\w-]+)`, 'g')),
              ].pop()?.[1]
          )
          .filter(Boolean)
      );
      for (const cls of subjects) {
        const normalized = cls.replace(new RegExp(`^${prefix}--`), 'cds--');
        let match = null;
        for (const rule of rules.styles.selectors) {
          if (!new RegExp(rule.class).test(normalized)) continue;
          if (rule.unless && block.selector.includes(rule.unless)) continue;
          const decls = rule.properties
            ? block.declarations.filter((d) =>
                rule.properties.some((p) => new RegExp(p).test(d.property))
              )
            : block.declarations;
          if (decls.length) {
            match = { rule, decl: decls[0], decls };
            break;
          }
        }
        const component =
          match?.rule.component ??
          pascal(normalized.replace(/^cds--/, '').split('__')[0]);
        if (match) {
          const { rule, decl, decls } = match;
          const symbol = rule.properties
            ? `selector:.${cls}[${decl.property}]`
            : `selector:.${cls}`;
          add(file, decl.line, symbol, component, rule, {
            declLines: decls.map((d) => d.line),
          });
        } else {
          const decl = block.declarations[0];
          add(
            file,
            decl.line,
            `selector:.${cls}[${decl.property}]`,
            component,
            rules.defaults.selector
          );
        }
      }
    }
  }

  const wc = auditWebComponents({
    files: files.filter((f) => !scans.has(f) || !isTestFile(f)),
    scans,
    read,
    data,
    add,
  });

  // ibm-products: test files too, so nothing is left importing the package.
  const ibmProducts = auditIbmProducts({ files, scans, read, data, add });

  let list = [...findings.values()];
  if (components?.length) {
    const wanted = new Set(components.map((c) => c.toLowerCase()));
    list = list.filter((f) => wanted.has(String(f.component).toLowerCase()));
  }
  // --paths: folders or files, relative to the app directory.
  const under = normalizePaths(paths);
  if (under)
    list = list.filter((f) =>
      under.some((p) => f.file === p || f.file.startsWith(`${p}/`))
    );

  // Tag renames are the same edit in tests that name the tag.
  for (const f of list) {
    if (f.codemod !== 'v12-wc-preview-tags') continue;
    const tag = /^<([a-z][\w-]*)>$/.exec(f.symbol)?.[1];
    const inTests = tests
      .filter((t) => read(t.file).includes(tag))
      .map((t) => t.file);
    if (inTests.length) f.codemodAlsoIn = inTests;
  }

  const testGaps = findTestGaps(list, tests, scans, fileSet, files, root, {
    classMap: testClassMap(data, prefix),
  });
  for (const f of list) {
    delete f.testPatterns;
    delete f.testReason;
    delete f.testSuggestion;
    delete f.identifiers;
  }

  const testInfo = detectTests(root, tests);
  const testEnvFixes = wc ? findTestEnvFixes(root, wc, testInfo, data) : [];

  return {
    target: root,
    scope: components?.length ? components : 'all',
    paths: under,
    prefix,
    ibmProducts,
    files: files.length,
    tests: testInfo,
    testEnvFixes,
    findings: list.sort(
      (a, b) =>
        a.file.localeCompare(b.file) ||
        a.line - b.line ||
        a.symbol.localeCompare(b.symbol)
    ),
    testGaps,
  };
}

/**
 * Test-environment fixes for a Web Components app (lib/test-env.mjs): what the
 * v12 barrels it imports need under jsdom/Vitest that its setup and config
 * don't already provide.
 */
function findTestEnvFixes(root, wc, testInfo, data) {
  const rules = data.rules.wc.testEnv;
  const needs = data.api.v12.webComponents.barrelTestNeeds ?? {};
  const readIf = (f) =>
    f && fs.existsSync(path.join(root, f))
      ? fs.readFileSync(path.join(root, f), 'utf8')
      : '';
  const setup = readIf(testInfo.setupFile);
  const config = readIf(testInfo.config);
  const where = { setupFile: testInfo.setupFile, config: testInfo.config };
  const fix = (kind, extra) => ({
    kind,
    ...where,
    ...extra,
    v12Doc: rules[kind].v12Doc,
    reason: rules[kind].reason,
  });
  const out = [];
  const jsdom = testInfo.environment === 'jsdom';
  if (jsdom && wc.formControls.length && !/\bsetFormValue\b/.test(setup))
    out.push(fix('element-internals', { components: wc.formControls }));
  const globals = [
    ...new Set(wc.barrels.flatMap((b) => needs[b]?.globals ?? [])),
  ]
    .filter((g) => !new RegExp(`\\b${g}\\b`).test(setup))
    .sort();
  if (jsdom && globals.length)
    out.push(
      fix('jsdom-globals', {
        globals,
        components: wc.barrels.filter((b) => needs[b]?.globals),
      })
    );
  const extensionless = wc.barrels.filter((b) => needs[b]?.extensionless);
  if (
    testInfo.runners.includes('vitest') &&
    extensionless.length &&
    !/['"]@carbon\/web-components['"]/.test(config)
  )
    out.push(fix('vitest-inline', { components: extensionless }));
  return out;
}

function detectTests(root, tests) {
  let pkg = {};
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  } catch {
    // no package.json
  }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const runner = [
    'vitest',
    'jest',
    'mocha',
    '@playwright/test',
    'cypress',
  ].filter((r) => r in deps);
  // Test environment and setup file, from the Vitest/Jest config.
  let environment = null;
  let setupFile = null;
  let config = null;
  const configs = fs
    .readdirSync(root)
    .filter((f) => /^(vite|vitest|jest)\.config\.[cm]?[jt]s$/.test(f))
    .sort(
      (a, b) =>
        (a.startsWith('vite.') ? 1 : 0) - (b.startsWith('vite.') ? 1 : 0)
    );
  for (const f of configs) {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    const env =
      /\b(?:test)?[eE]nvironment\s*:\s*['"](?:jest-environment-)?(jsdom|happy-dom|node)['"]/.exec(
        text
      )?.[1];
    const setup = /\bsetupFiles(?:AfterEnv)?\s*:\s*\[?\s*['"]([^'"]+)['"]/.exec(
      text
    )?.[1];
    if (env || setup) {
      config ??= f;
      environment ??= env ?? null;
      setupFile ??= setup ?? null;
    }
  }
  if (pkg.jest) {
    config ??= 'package.json';
    environment ??= /jsdom/.test(pkg.jest.testEnvironment ?? '')
      ? 'jsdom'
      : null;
    setupFile ??=
      [
        ...(pkg.jest.setupFilesAfterEnv ?? []),
        ...(pkg.jest.setupFiles ?? []),
      ][0] ?? null;
  }
  if (
    !environment &&
    tests.some((t) =>
      /@(vitest|jest)-environment\s+jsdom/.test(
        fs.readFileSync(path.join(root, t.file), 'utf8')
      )
    )
  )
    environment = 'jsdom';
  if (setupFile) {
    setupFile = path.posix.normalize(
      setupFile.replace(/^<rootDir>\//, '').replace(/^\.\//, '')
    );
    if (!fs.existsSync(path.join(root, setupFile))) setupFile = null;
  }
  return {
    script: pkg.scripts?.test ?? null,
    runners: runner,
    environment,
    setupFile,
    config,
    files: tests.map((t) => t.file),
    count: tests.reduce((n, t) => n + t.scan.tests.length, 0),
  };
}

/**
 * Test gaps: tests that a change breaks (breaks: true) and changes no test can
 * see (breaks: false).
 */
function findTestGaps(
  findings,
  tests,
  scans,
  fileSet,
  files,
  root,
  { classMap }
) {
  const gaps = new Map();
  const word = (id) => new RegExp(`\\b${id.replace(/[$]/g, '\\$')}\\b`);

  // source file -> [{ testFile, locals, rendersInFile }]
  const coverage = new Map();
  for (const t of tests) {
    const text = fs.readFileSync(path.join(root, t.file), 'utf8');
    for (const imp of t.scan.imports) {
      const src = resolveRelative(t.file, imp.source, fileSet);
      // Side-effect imports (`import './main'`) cover a file too: Web
      // Components apps register and render that way.
      if (!src) continue;
      const entry = coverage.get(src) ?? new Map();
      const c = entry.get(t.file) ?? {
        test: t,
        locals: new Set(),
        renders: false,
      };
      if (imp.local) {
        c.locals.add(imp.local);
        if (text.includes(`<${imp.local}`)) c.renders = true;
      }
      entry.set(t.file, c);
      coverage.set(src, entry);
    }
  }

  // Style files are covered through the components that import them.
  const styleOwners = new Map();
  for (const [file, scan] of scans)
    for (const imp of scan.imports) {
      const target = resolveRelative(file, imp.source, fileSet);
      if (target && /\.s?css$/.test(target))
        styleOwners.set(target, [...(styleOwners.get(target) ?? []), file]);
    }

  const broken = new Set(); // finding keys with a breaking gap
  for (const f of findings) {
    if (!f.testImpact || f.testImpact === 'none') continue;
    if (/\.s?css$/.test(f.file)) continue;
    const covering = coverage.get(f.file);
    if (!covering) continue;
    for (const { test, locals, renders } of covering.values()) {
      for (const block of test.scan.tests) {
        // Web Components findings (tags, imports) have no JSX or locals to
        // follow; their testPatterns decide.
        const involved =
          /^(<|import:@carbon\/web-components|register:)/.test(f.symbol) ||
          block.jsx.some((j) => locals.has(j)) ||
          (block.jsx.length === 0 && renders) ||
          [...locals].some((l) => word(l).test(block.text));
        if (!involved) continue;
        const hit =
          f.testPatterns?.find((p) => new RegExp(p).test(block.text)) ??
          (f.identifiers ?? []).find((id) => word(id).test(block.text));
        const snapshot =
          f.testImpact === 'markup' &&
          /toMatch(Inline)?Snapshot\(/.test(block.text) &&
          block.jsx.some((j) => locals.has(j));
        if (!hit && !snapshot) continue;
        const key = `${test.file}\0${block.name}`;
        // How the test can be fixed by script: a snapshot to re-record, or
        // class names with a verified one-to-one v12 rename. null: a task.
        let fix = null;
        if (snapshot && !hit) fix = { kind: 'snapshot' };
        else if (hit && !f.identifiers?.includes(hit)) {
          const mapped = applyClassMap(block.text, classMap);
          const stillHits = (f.testPatterns ?? []).some((p) =>
            new RegExp(p).test(mapped.text)
          );
          if (mapped.used.length && !stillHits)
            fix = {
              kind: 'class-map',
              classes: mapped.used.map((c) => `${c.from} → ${c.to}`),
            };
        }
        const reason = f.identifiers?.includes(hit)
          ? `Asserts ${hit}, which is wired to ${f.symbol}; that no longer applies in v12.`
          : snapshot && !f.testPatterns?.includes(hit)
            ? `${f.component}'s v12 markup changes, so the snapshot changes.${f.testReason ? ` ${f.testReason}` : ''}`
            : (f.testReason ??
              `Depends on ${f.component} markup that changes in v12.`);
        const existing = gaps.get(key);
        if (existing) {
          if (!existing.components.includes(f.component))
            existing.components.push(f.component);
          // Fixed by script only if every cause is.
          if (JSON.stringify(existing.fix) !== JSON.stringify(fix))
            existing.fix = null;
        } else {
          gaps.set(key, {
            file: test.file,
            line: block.line,
            test: block.name,
            components: [f.component],
            breaks: true,
            reason,
            suggestion:
              f.testSuggestion ??
              (snapshot
                ? 'Review the snapshot diff, then update it.'
                : 'Update the assertion to the v12 behaviour.'),
            finding: f.symbol,
            findingFile: f.file,
            v12Doc: f.v12Doc,
            cause: f.identifiers?.includes(hit)
              ? { kind: 'dropped-prop', identifier: hit }
              : snapshot && !hit
                ? { kind: 'snapshot' }
                : { kind: 'pattern', pattern: hit },
            fix,
          });
        }
        broken.add(`${f.file}\0${f.symbol}`);
      }
    }
  }

  // Changes no test can see: visual changes anywhere, and markup changes in
  // files without tests (tests that query by role and text survive markup
  // changes, so those aren't gaps).
  for (const f of findings) {
    if (!f.testImpact || f.testImpact === 'none') continue;
    if (broken.has(`${f.file}\0${f.symbol}`)) continue;
    const owners = /\.s?css$/.test(f.file)
      ? (styleOwners.get(f.file) ?? [])
      : [f.file];
    for (const owner of owners) {
      const covering = coverage.get(owner);
      if (covering && f.testImpact !== 'visual' && !f.alsoVisual) continue;
      const file = covering ? [...covering.keys()][0] : owner;
      const key = `${file}\0visual`;
      const gap = gaps.get(key) ?? {
        file,
        components: [],
        breaks: false,
        reason: covering
          ? 'These changes are visual. The existing tests keep passing, so nothing in the suite would catch a layout or appearance regression.'
          : `${owner} has no tests, so these v12 changes are only caught by eye.`,
        suggestion: covering
          ? 'Add visual regression coverage for the affected states, and review fixed-width layouts.'
          : 'Add a visual regression test (or at least a render test) before migrating.',
      };
      if (!gap.components.includes(f.component))
        gap.components.push(f.component);
      gaps.set(key, gap);
    }
  }
  return [...gaps.values()].map((g) => ({
    ...g,
    component: g.components.join(', '),
  }));
}

/** `./src/billing/` -> `src/billing`; null when no paths are given. */
export function normalizePaths(paths) {
  const list = (paths ?? [])
    .map((p) =>
      path.posix.normalize(p.replaceAll('\\', '/')).replace(/^\.\/|\/$/g, '')
    )
    .filter((p) => p && p !== '.');
  return list.length ? list : null;
}

const csv = (value) =>
  value
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      components: { type: 'string' },
      paths: { type: 'string' },
      out: { type: 'string' },
      check: { type: 'string', multiple: true, default: [] },
    },
  });
  if (!positionals[0]) {
    console.error(
      "Usage: audit.mjs <app-dir> [--components A,B] [--paths dir,dir] [--out file] [--check '<file>:<symbol>' ...]"
    );
    process.exit(1);
  }
  const result = await audit(positionals[0], {
    components: csv(values.components),
    paths: csv(values.paths),
  });
  // --check: a task's "done when". Exits 1 while any named finding remains
  // (outcome no-change aside: that one is information, not work).
  if (values.check.length) {
    const left = values.check.filter((key) =>
      result.findings.some(
        (f) => `${f.file}:${f.symbol}` === key && f.outcome !== 'no-change'
      )
    );
    for (const key of values.check)
      console.log(`${left.includes(key) ? '✗ still there' : '✓ gone'}  ${key}`);
    process.exit(left.length ? 1 : 0);
  }
  const json = `${JSON.stringify(result, null, 2)}\n`;
  if (values.out) {
    fs.mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true });
    fs.writeFileSync(values.out, json);
    console.error(
      `${result.findings.length} findings, ${result.testGaps.length} test gaps -> ${values.out}`
    );
  } else process.stdout.write(json);
}
