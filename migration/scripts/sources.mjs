/**
 * Where each example ecosystem comes from. The key is the directory under
 * `examples/generated/` (`<ecosystem>/<framework>`), named after the v11
 * source package.
 *
 *  type: 'stackblitz'  a deployed Storybook that publishes
 *                      `stackblitz/index.json` and `stackblitz/<story-id>.json`
 *                      (carbon's tasks/storybook-stackblitz). `repoDir` is the
 *                      package folder upstream, used to restore binary assets.
 *  notResolvedByCarbon packages the upstream projects use that Carbon's own
 *                      lockfile doesn't resolve: one fixed version each, with
 *                      the reason. Anything else unresolved fails the example.
 */
export const SOURCES = {
  'carbon/react': {
    type: 'stackblitz',
    package: '@carbon/react',
    repoDir: 'react',
    storybook: 'https://react.carbondesignsystem.com',
  },
  'carbon/web-components': {
    type: 'stackblitz',
    package: '@carbon/web-components',
    repoDir: 'web-components',
    storybook: 'https://web-components.carbondesignsystem.com',
    notResolvedByCarbon: {
      'vite-plugin-lit-css': {
        version: '3.1.0',
        reason:
          "Carbon's StackBlitz export adds it (at latest) to load story Sass into Lit; Carbon's own Storybook uses @mordech/vite-lit-loader instead, so its lockfile has no version. Build tooling only. 3.1.0 was the current release on 2026-12-09; its peers accept Carbon's Vite 8 and Lit 3.",
      },
    },
  },
};
