/**
 * Copyright IBM Corp. 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Replaces the deprecated PageHeader namespace (preview__PageHeader,
 * unstable__PageHeader), removed in v12, with the stable named exports:
 * `Root` becomes `PageHeader`, any other member `Foo` becomes `PageHeaderFoo`
 * (members already named `PageHeaderFoo` keep their name). Props carry over.
 *
 * Before:  import { preview__PageHeader as PageHeader } from '@carbon/react';
 *          <PageHeader.Root><PageHeader.Content title="…" /></PageHeader.Root>
 * After:   import { PageHeader, PageHeaderContent } from '@carbon/react';
 *          <PageHeader><PageHeaderContent title="…" /></PageHeader>
 *
 * A file that uses the namespace other than through `.Member` access, or that
 * already has another binding with one of the new names, is left unchanged.
 */

'use strict';

const { printOptionsFor, CARBON_REACT } = require('./v12-utils');

const NAMESPACES = new Set(['preview__PageHeader', 'unstable__PageHeader']);

const memberName = (m) =>
  m === 'Root'
    ? 'PageHeader'
    : m.startsWith('PageHeader')
      ? m
      : `PageHeader${m}`;

function transform(fileInfo, api, options) {
  const j = api.jscodeshift;
  const root = j(fileInfo.source);
  const printOptions = options.printOptions || printOptionsFor(fileInfo.source);

  const specs = root
    .find(j.ImportDeclaration, { source: { value: CARBON_REACT } })
    .find(j.ImportSpecifier)
    .filter((p) => NAMESPACES.has(p.node.imported.name));
  if (!specs.size()) return null;

  const namespaces = new Set(specs.nodes().map((s) => s.local.name));
  const uses = []; // { path, kind, member }
  let unsupported = false;

  root.find(j.JSXMemberExpression).forEach((p) => {
    const o = p.node.object;
    if (o.type === 'JSXIdentifier' && namespaces.has(o.name))
      uses.push({ path: p, kind: 'jsx', member: p.node.property.name });
  });
  root.find(j.MemberExpression).forEach((p) => {
    const o = p.node.object;
    if (o.type === 'Identifier' && namespaces.has(o.name)) {
      if (p.node.computed) unsupported = true;
      else uses.push({ path: p, kind: 'id', member: p.node.property.name });
    }
  });
  root.find(j.TSQualifiedName).forEach((p) => {
    const l = p.node.left;
    if (l.type === 'Identifier' && namespaces.has(l.name))
      uses.push({ path: p, kind: 'id', member: p.node.right.name });
  });

  // Any other reference to the namespace (passed around, spread, aliased).
  const covered = new Set(uses.map((u) => u.path.node));
  root.find(j.Identifier).forEach((p) => {
    if (!namespaces.has(p.node.name)) return;
    const parent = p.parent.node;
    if (parent.type === 'ImportSpecifier') return;
    if (
      covered.has(parent) &&
      (parent.object === p.node || parent.left === p.node)
    )
      return;
    unsupported = true;
  });
  root.find(j.JSXIdentifier).forEach((p) => {
    if (!namespaces.has(p.node.name)) return;
    if (covered.has(p.parent.node) && p.parent.node.object === p.node) return;
    unsupported = true; // <PageHeader /> without a member
  });
  if (unsupported) return null;

  const names = [...new Set(uses.map((u) => memberName(u.member)))].sort();

  // Collisions with other bindings in the file.
  const taken = new Set();
  root.find(j.ImportSpecifier).forEach((p) => {
    if (!NAMESPACES.has(p.node.imported.name)) taken.add(p.node.local.name);
  });
  root
    .find(j.ImportDefaultSpecifier)
    .forEach((p) => taken.add(p.node.local.name));
  root
    .find(j.ImportNamespaceSpecifier)
    .forEach((p) => taken.add(p.node.local.name));
  root
    .find(j.VariableDeclarator, { id: { type: 'Identifier' } })
    .forEach((p) => taken.add(p.node.id.name));
  root
    .find(j.FunctionDeclaration)
    .forEach((p) => p.node.id && taken.add(p.node.id.name));
  root
    .find(j.ClassDeclaration)
    .forEach((p) => p.node.id && taken.add(p.node.id.name));
  // Same name imported from @carbon/react already is fine (not a collision).
  const fromCarbon = new Set();
  root
    .find(j.ImportDeclaration, { source: { value: CARBON_REACT } })
    .find(j.ImportSpecifier)
    .forEach((p) => {
      if (p.node.imported.name === p.node.local.name)
        fromCarbon.add(p.node.local.name);
    });
  if (names.some((n) => taken.has(n) && !fromCarbon.has(n))) return null;

  for (const { path, kind, member } of uses) {
    const name = memberName(member);
    j(path).replaceWith(
      kind === 'jsx' ? j.jsxIdentifier(name) : j.identifier(name)
    );
  }

  // Swap the namespace specifier for the named ones, in place.
  specs.forEach((p) => {
    const decl = p.parent.node;
    const existing = new Set(
      decl.specifiers
        .filter(
          (s) =>
            s.type === 'ImportSpecifier' && !NAMESPACES.has(s.imported.name)
        )
        .map((s) => s.local.name)
    );
    const i = decl.specifiers.indexOf(p.node);
    const added = names
      .filter((n) => !existing.has(n))
      .map((n) => j.importSpecifier(j.identifier(n)));
    decl.specifiers.splice(i, 1, ...added);
    names.forEach((n) => existing.add(n));
  });

  return root.toSource(printOptions);
}

module.exports = transform;
module.exports.parser = 'tsx';
module.exports.memberName = memberName;
