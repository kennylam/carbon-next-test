/**
 * Where each example ecosystem comes from. The key is the directory under
 * `examples/generated/` (`<ecosystem>/<framework>`), named after the v11
 * source package.
 *
 *  type: 'stackblitz'  a deployed Storybook that publishes
 *                      `stackblitz/index.json` and `stackblitz/<story-id>.json`
 *                      (carbon's tasks/storybook-stackblitz). `repoDir` is the
 *                      package folder upstream, used to restore binary assets.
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
  },
};
