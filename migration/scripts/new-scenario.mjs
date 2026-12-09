#!/usr/bin/env node
/**
 * Scaffolds a hand-authored scenario under
 * examples/scenarios/<ecosystem>/<framework>/<slug>/.
 *
 *   node migration/scripts/new-scenario.mjs carbon/react overflow-menu --title "OverflowMenu usage"
 *   node migration/scripts/new-scenario.mjs ibm-products/react tearsheet --deps @carbon/ibm-products
 *   node migration/scripts/new-scenario.mjs carbon/styles theme-tokens
 *   node migration/scripts/new-scenario.mjs carbon/web-components class-imports
 *
 * Writes scenario.json, a stub expected.json and a v11/ project: Vite +
 * strict TypeScript (`build` = `tsc --noEmit && vite build`, so APIs removed
 * in v12 fail the build) and, for React, Vitest + Testing Library (`test`); for
 * Web Components, Lit and Vitest in jsdom (`test`), with decorators enabled.
 * Carbon packages are `latest`; every other dependency is pinned like the
 * other scenarios (pin-scenarios.mjs: Carbon's own resolution, else
 * examples/scenarios/dependencies.json). Refuses to overwrite an existing
 * scenario, and fails on a dependency neither pins.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { scenariosRoot, toJson } from './lib.mjs';
import { NPMRC, scenarioVersions } from './pin-scenarios.mjs';
import { pinDependencies } from './resolutions.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    title: { type: 'string' },
    deps: { type: 'string', multiple: true, default: [] },
  },
});
const [key, slug] = positionals;
if (!key?.includes('/') || !slug || !/^[a-z0-9-]+$/.test(slug)) {
  console.error(
    'Usage: new-scenario.mjs <ecosystem>/<framework> <slug> [--title ..] [--deps pkg ...]'
  );
  process.exit(1);
}
const [ecosystem, framework] = key.split('/');
const dir = path.join(scenariosRoot, ecosystem, framework, slug);
try {
  await fs.access(dir);
  console.error(`${path.relative(process.cwd(), dir)} already exists`);
  process.exit(1);
} catch {
  // free
}

const react = framework === 'react';
const wc = framework === 'web-components';
// Placeholder versions; pinDependencies below sets the real ones.
const latest = (names) =>
  Object.fromEntries(names.sort().map((name) => [name, 'latest']));

const pkg = {
  name: `scenario-${ecosystem}-${framework}-${slug}`,
  private: true,
  type: 'module',
  scripts: {
    build: 'tsc --noEmit && vite build',
    ...(react || wc ? { test: 'vitest run' } : {}),
  },
  dependencies: latest(
    react
      ? ['@carbon/react', 'react', 'react-dom', ...values.deps]
      : wc
        ? ['@carbon/styles', '@carbon/web-components', 'lit', ...values.deps]
        : ['@carbon/styles', ...values.deps]
  ),
  devDependencies: latest(
    react
      ? [
          '@testing-library/dom', // peer of @testing-library/react 16
          '@testing-library/jest-dom',
          '@testing-library/react',
          '@testing-library/user-event',
          '@types/react',
          '@types/react-dom',
          '@vitejs/plugin-react',
          'jsdom',
          'sass',
          'typescript',
          'vite',
          'vitest',
        ]
      : wc
        ? ['jsdom', 'sass', 'typescript', 'vite', 'vitest']
        : ['sass', 'typescript', 'vite']
  ),
};
const names = ['dependencies', 'devDependencies'].flatMap((f) =>
  Object.keys(pkg[f])
);
const { versions, unresolved, file } = await scenarioVersions(names);
if (unresolved.length) {
  console.error(
    `Not resolved by Carbon and not in ${path.relative(process.cwd(), file)} notResolvedByCarbon: ${unresolved.join(', ')}. Add a pin there (with its reason) first.`
  );
  process.exit(1);
}
pinDependencies(pkg, versions);

const files = {
  'package.json': toJson(pkg),
  '.npmrc': NPMRC,
  'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${values.title ?? slug}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.${react ? 'tsx' : 'ts'}"></script>
  </body>
</html>
`,
  'tsconfig.json': toJson({
    compilerOptions: {
      target: 'ES2022',
      lib: ['ES2022', 'DOM', 'DOM.Iterable'],
      module: 'ESNext',
      moduleResolution: 'bundler',
      ...(react ? { jsx: 'react-jsx' } : {}),
      ...(wc
        ? { experimentalDecorators: true, useDefineForClassFields: false }
        : {}),
      strict: true,
      noEmit: true,
      isolatedModules: true,
      skipLibCheck: true,
      types: react || wc ? ['vite/client', 'vitest/globals'] : ['vite/client'],
    },
    include: ['src'],
  }),
  ...(react
    ? {
        'vite.config.ts': `import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/setup-tests.ts'],
    css: false,
  },
});
`,
        'src/main.tsx': `import { createRoot } from 'react-dom/client';
import './index.scss';
import App from './App';

createRoot(document.getElementById('root')!).render(<App />);
`,
        'src/App.tsx': `export default function App() {
  return null;
}
`,
        'src/index.scss': `@use '@carbon/react';
`,
        'src/setup-tests.ts': `import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(cleanup);

// jsdom lacks these; consumer test setups typically stub them.
class NoopObserver {
  root = null;
  rootMargin = '';
  thresholds = [];
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
globalThis.ResizeObserver ??= NoopObserver as unknown as typeof ResizeObserver;
globalThis.IntersectionObserver ??=
  NoopObserver as unknown as typeof IntersectionObserver;
window.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  }) as MediaQueryList;
`,
      }
    : wc
      ? {
          'vite.config.ts': `import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/setup-tests.ts'],
    css: false,
  },
});
`,
          'src/setup-tests.ts': `// Test setup for vitest (jsdom).
`,
          'src/main.ts': `import './index.scss';
`,
          'src/index.scss': `@use '@carbon/styles';
`,
          'src/main.test.ts': `import './main';

it('registers the Carbon elements the app renders', () => {
  expect(customElements.get('cds-button')).toBeDefined();
});
`,
        }
      : {
          'vite.config.ts': `import { defineConfig } from 'vite';

export default defineConfig({});
`,
          'src/main.ts': `import './index.scss';
`,
          'src/index.scss': `@use '@carbon/styles';
`,
        }),
};

for (const [file, content] of Object.entries(files)) {
  const target = path.join(dir, 'v11', file);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}
await fs.writeFile(
  path.join(dir, 'scenario.json'),
  toJson({
    slug,
    ecosystem,
    framework,
    title: values.title ?? slug,
    description: '',
    exercises: [],
  })
);
await fs.writeFile(
  path.join(dir, 'expected.json'),
  toJson({ findings: [], testGaps: [], mustNotContain: [] })
);
console.log(`Created ${path.relative(process.cwd(), dir)}`);
