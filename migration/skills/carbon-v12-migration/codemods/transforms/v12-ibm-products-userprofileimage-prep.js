/**
 * Copyright IBM Corp. 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Runs before ibm-products-update-userprofileimage. ibm-products'
 * UserProfileImage shows the initials when both initials and kind (or icon)
 * are set; @carbon/react's UserAvatar shows renderIcon over name. The upstream
 * transform turns initials into name and kind/icon into renderIcon, so the
 * avatar would show an icon instead of the initials. Where initials is set,
 * this drops kind and icon, which had no visible effect.
 */

'use strict';

const { printOptionsFor } = require('./v12-utils');

function transform(fileInfo, api, options = {}) {
  const j = api.jscodeshift;
  const root = j(fileInfo.source);

  const locals = new Set();
  root
    .find(j.ImportDeclaration, { source: { value: '@carbon/ibm-products' } })
    .forEach((p) => {
      for (const s of p.node.specifiers ?? [])
        if (
          s.type === 'ImportSpecifier' &&
          s.imported.name === 'UserProfileImage'
        )
          locals.add(s.local.name);
    });
  if (!locals.size) return null;

  let changed = 0;
  const dropped = new Set(); // icon identifiers no longer passed
  root.find(j.JSXOpeningElement).forEach((p) => {
    const { name, attributes: attrs } = p.node;
    if (name.type !== 'JSXIdentifier' || !locals.has(name.name)) return;
    const has = (n) =>
      attrs.some((a) => a.type === 'JSXAttribute' && a.name.name === n);
    if (!has('initials')) return;
    // A spread could set initials to empty; leave those alone.
    if (attrs.some((a) => a.type !== 'JSXAttribute')) return;
    const keep = attrs.filter((a) => !['kind', 'icon'].includes(a.name.name));
    if (keep.length === attrs.length) return;
    for (const a of attrs)
      if (a.name.name === 'icon' && a.value?.expression?.type === 'Identifier')
        dropped.add(a.value.expression.name);
    attrs.splice(0, attrs.length, ...keep);
    changed += 1;
  });
  if (!changed) return null;
  // Remove imports of icons that nothing else uses now.
  for (const name of dropped) {
    const refs =
      root
        .find(j.Identifier, { name })
        .filter((p) => p.parent.node.type !== 'ImportSpecifier').length +
      root.find(j.JSXIdentifier, { name }).length;
    if (refs) continue;
    root.find(j.ImportSpecifier, { local: { name } }).forEach((p) => {
      const decl = p.parent;
      j(p).remove();
      if (!decl.node.specifiers.length) j(decl).remove();
    });
  }
  return root.toSource(
    options.printOptions || printOptionsFor(fileInfo.source)
  );
}

module.exports = transform;
module.exports.parser = 'tsx';
