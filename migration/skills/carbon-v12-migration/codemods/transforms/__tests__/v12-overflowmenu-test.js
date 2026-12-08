/**
 * Copyright IBM Corp. 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

'use strict';

const { defineTest } = require('jscodeshift/dist/testUtils');

defineTest(__dirname, 'v12-overflowmenu', null, 'v12-overflowmenu', {
  parser: 'tsx',
});
defineTest(
  __dirname,
  'v12-overflowmenu',
  { remove: 'onOpen,menuOptionsClass' },
  'v12-overflowmenu-remove',
  { parser: 'tsx' }
);
