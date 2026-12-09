/**
 * Copyright IBM Corp. 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Helpers shared by the v12-* transforms.
 */

'use strict';

const CARBON_REACT = '@carbon/react';

const defaultPrintOptions = {
  quote: 'single',
  trailingComma: true,
};

/**
 * Print options for a file. recast guesses the indent width from every line,
 * so the ` * ` lines of doc comments can make it 1: take it from code lines.
 */
function printOptionsFor(source) {
  let tabWidth = 0;
  let useTabs = false;
  for (const line of source.split('\n')) {
    const m = /^([ \t]+)(\S)/.exec(line);
    if (!m || m[2] === '*' || line.trimStart().startsWith('//')) continue;
    if (m[1].includes('\t')) {
      useTabs = true;
      break;
    }
    if (!tabWidth || m[1].length < tabWidth) tabWidth = m[1].length;
  }
  return { ...defaultPrintOptions, tabWidth: tabWidth || 2, useTabs };
}

/** Local name -> imported name, for named imports from @carbon/react. */
function carbonImports(j, root, source = CARBON_REACT) {
  const locals = new Map();
  root.find(j.ImportDeclaration, { source: { value: source } }).forEach((p) => {
    for (const s of p.node.specifiers ?? []) {
      if (s.type === 'ImportSpecifier')
        locals.set(s.local.name, s.imported.name);
    }
  });
  return locals;
}

/** The Carbon export a JSX element renders, or null. */
function componentOf(element, locals) {
  const name = element.openingElement?.name ?? element.name;
  if (!name || name.type !== 'JSXIdentifier') return null;
  return locals.get(name.name) ?? null;
}

function attrName(attr) {
  if (attr.type !== 'JSXAttribute') return null;
  return attr.name.type === 'JSXNamespacedName'
    ? `${attr.name.namespace.name}:${attr.name.name.name}`
    : attr.name.name;
}

function findAttr(opening, name) {
  return opening.attributes.find((a) => attrName(a) === name) ?? null;
}

/**
 * The static value of an attribute: `{ bare: true }` for `<X prop />`,
 * `{ literal }` for strings, numbers and booleans, else `{ dynamic: true }`.
 */
function staticValue(attr) {
  const v = attr.value;
  if (v == null) return { bare: true, literal: true };
  if (v.type === 'StringLiteral' || v.type === 'Literal')
    return { literal: v.value };
  if (v.type === 'JSXExpressionContainer') {
    const e = v.expression;
    if (
      e.type === 'StringLiteral' ||
      e.type === 'NumericLiteral' ||
      e.type === 'BooleanLiteral' ||
      (e.type === 'Literal' && e.value !== null)
    )
      return { literal: e.value };
    if (e.type === 'TemplateLiteral' && e.expressions.length === 0)
      return { literal: e.quasis.map((q) => q.value.cooked).join('') };
  }
  return { dynamic: true };
}

/** A string literal printed with double quotes, as JSX attributes usually are. */
function jsxString(j, value) {
  // recast prints extra.raw for Literal nodes only, not StringLiteral.
  const node = j.literal(value);
  if (!value.includes('"')) node.extra = { rawValue: value, raw: `"${value}"` };
  return node;
}

function stringAttr(j, name, value) {
  return j.jsxAttribute(j.jsxIdentifier(name), jsxString(j, value));
}

function renameAttr(j, attr, name) {
  attr.name = j.jsxIdentifier(name);
}

/** Is `local` referenced anywhere other than its import specifier? */
function isReferenced(j, root, local) {
  const ids = root
    .find(j.Identifier, { name: local })
    .filter((p) => !isImportBinding(p) && !isNonReferenceKey(p));
  const jsx = root.find(j.JSXIdentifier, { name: local }).filter((p) => {
    const parent = p.parent.node;
    return (
      parent.type === 'JSXOpeningElement' ||
      parent.type === 'JSXClosingElement' ||
      (parent.type === 'JSXMemberExpression' && parent.object === p.node)
    );
  });
  return ids.size() + jsx.size() > 0;
}

function isImportBinding(p) {
  const t = p.parent.node.type;
  return (
    t === 'ImportSpecifier' ||
    t === 'ImportDefaultSpecifier' ||
    t === 'ImportNamespaceSpecifier'
  );
}

function isNonReferenceKey(p) {
  const parent = p.parent.node;
  if (
    (parent.type === 'MemberExpression' ||
      parent.type === 'OptionalMemberExpression') &&
    parent.property === p.node &&
    !parent.computed
  )
    return true;
  if (
    (parent.type === 'ObjectProperty' || parent.type === 'Property') &&
    parent.key === p.node &&
    !parent.computed &&
    !parent.shorthand
  )
    return true;
  if (parent.type === 'TSQualifiedName' && parent.right === p.node) return true;
  return false;
}

/**
 * Removes the given imported names from `source` imports when nothing in the
 * file references them any more. Drops a declaration left with no
 * specifiers. Returns true if anything was removed.
 */
function removeUnusedImports(j, root, source, names) {
  let changed = false;
  root.find(j.ImportDeclaration, { source: { value: source } }).forEach((p) => {
    const before = p.node.specifiers.length;
    p.node.specifiers = p.node.specifiers.filter(
      (s) =>
        s.type !== 'ImportSpecifier' ||
        !names.has(s.imported.name) ||
        isReferenced(j, root, s.local.name)
    );
    if (p.node.specifiers.length !== before) {
      changed = true;
      if (p.node.specifiers.length === 0) {
        keepLeadingComments(p);
        j(p).remove();
      }
    }
  });
  return changed;
}

/**
 * Before a statement is removed: moves its leading comments (a licence
 * header, say) to the next statement, so they aren't removed with it.
 */
function keepLeadingComments(path) {
  const leading = (path.node.comments ?? []).filter((c) => c.leading);
  if (!leading.length) return;
  const body = path.parent.node.body;
  const next = Array.isArray(body) ? body[body.indexOf(path.node) + 1] : null;
  if (!next) return;
  next.comments = [...leading, ...(next.comments ?? [])];
}

/** Adds named imports to the first `source` import (or a new one). */
function addNamedImports(j, root, source, names) {
  const decls = root.find(j.ImportDeclaration, { source: { value: source } });
  const existing = new Set();
  decls.forEach((p) =>
    p.node.specifiers.forEach((s) => {
      if (s.type === 'ImportSpecifier') existing.add(s.local.name);
    })
  );
  const missing = names.filter((n) => !existing.has(n));
  if (!missing.length) return;
  const specs = missing.map((n) => j.importSpecifier(j.identifier(n)));
  if (decls.size()) {
    decls.get().node.specifiers.push(...specs);
    return;
  }
  const decl = j.importDeclaration(specs, j.stringLiteral(source));
  const imports = root.find(j.ImportDeclaration);
  if (imports.size()) imports.at(-1).insertAfter(decl);
  else root.get().node.program.body.unshift(decl);
}

module.exports = {
  CARBON_REACT,
  defaultPrintOptions,
  printOptionsFor,
  carbonImports,
  componentOf,
  attrName,
  findAttr,
  staticValue,
  jsxString,
  stringAttr,
  renameAttr,
  isReferenced,
  removeUnusedImports,
  keepLeadingComments,
  addNamedImports,
};
