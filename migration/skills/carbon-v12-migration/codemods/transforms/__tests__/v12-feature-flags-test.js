/**
 * Copyright IBM Corp. 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

'use strict';

const { defineTest } = require('jscodeshift/dist/testUtils');

defineTest(__dirname, 'v12-feature-flags', null, 'v12-feature-flags', {
  parser: 'tsx',
});
defineTest(
  __dirname,
  'v12-feature-flags',
  { remove: 'enable-v12-dynamic-floating-styles' },
  'v12-feature-flags-remove',
  { parser: 'tsx' }
);
defineTest(__dirname, 'v12-feature-flags', null, 'v12-feature-flags-hook', {
  parser: 'tsx',
});
defineTest(__dirname, 'v12-feature-flags', null, 'v12-feature-flags-indent', {
  parser: 'tsx',
});
