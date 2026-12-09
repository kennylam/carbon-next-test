/**
 * Copyright IBM Corp. 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Moves selectable StructuredLists to v12, where each row renders its own
 * radio icon cell (first) and the head row an empty cell to match.
 * Replaces enable-v12-structured-list-visible-icons.
 *
 * In a <StructuredListWrapper selection>:
 * - every StructuredListRow (head included) gets `selection`; rows rendered by
 *   a function called inside the wrapper count too;
 * - cells holding a CheckmarkFilled icon are removed;
 * - when one was, the head row's trailing empty placeholder cell is removed;
 * - the CheckmarkFilled import is removed once unused.
 * StructuredListInput stays: v12 keeps it as the row's radio input.
 *
 * Files without a selectable list are returned unchanged (null).
 */

'use strict';

const {
  printOptionsFor,
  carbonImports,
  componentOf,
  findAttr,
  staticValue,
  removeUnusedImports,
} = require('./v12-utils');

const ICONS = '@carbon/icons-react';

function isEmptyCell(cell) {
  return cell.children.every((c) => {
    if (c.type === 'JSXText') return !c.value.trim();
    if (c.type !== 'JSXExpressionContainer') return false;
    const e = c.expression;
    return (
      e.type === 'JSXEmptyExpression' ||
      (e.type === 'StringLiteral' && !e.value.trim()) ||
      (e.type === 'Literal' && (e.value === null || !String(e.value).trim())) ||
      e.type === 'NullLiteral'
    );
  });
}

/** Removes `child` and the whitespace-only text just before it. */
function removeChild(parent, child) {
  const i = parent.children.indexOf(child);
  const prev = parent.children[i - 1];
  const start =
    prev && prev.type === 'JSXText' && !prev.value.trim() ? i - 1 : i;
  parent.children.splice(start, i - start + 1);
}

function transform(fileInfo, api, options) {
  const j = api.jscodeshift;
  const root = j(fileInfo.source);
  const printOptions = options.printOptions || printOptionsFor(fileInfo.source);
  const locals = carbonImports(j, root);
  const icons = carbonImports(j, root, ICONS);
  const checkmarks = new Set(
    [...icons]
      .filter(([, imported]) => imported === 'CheckmarkFilled')
      .map(([l]) => l)
  );
  const is = (node, name) => componentOf(node, locals) === name;

  const wrappers = root.find(j.JSXElement).filter((p) => {
    if (!is(p.node, 'StructuredListWrapper')) return false;
    const sel = findAttr(p.node.openingElement, 'selection');
    return sel && staticValue(sel).literal === true;
  });
  if (!wrappers.size()) return null;

  // Functions called inside a wrapper, which may render its rows.
  const called = new Set();
  wrappers.forEach((w) =>
    j(w)
      .find(j.CallExpression)
      .forEach((c) => {
        if (c.node.callee.type === 'Identifier') called.add(c.node.callee.name);
        // rows.map(renderRow): a function passed by reference
        for (const arg of c.node.arguments)
          if (arg.type === 'Identifier') called.add(arg.name);
      })
  );
  const scopes = [...wrappers.paths()];
  root.find(j.FunctionDeclaration).forEach((p) => {
    if (p.node.id && called.has(p.node.id.name)) scopes.push(p);
  });
  root.find(j.VariableDeclarator).forEach((p) => {
    if (
      p.node.id.type === 'Identifier' &&
      called.has(p.node.id.name) &&
      /Function/.test(p.node.init?.type ?? '')
    )
      scopes.push(p);
  });

  let changed = false;
  let removedCheckmark = false;
  const rows = new Set();
  for (const scope of scopes)
    j(scope)
      .find(j.JSXElement)
      .forEach((p) => {
        if (is(p.node, 'StructuredListRow')) rows.add(p.node);
      });

  const headRows = [];
  for (const row of rows) {
    const opening = row.openingElement;
    if (!findAttr(opening, 'selection')) {
      opening.attributes.push(j.jsxAttribute(j.jsxIdentifier('selection')));
      changed = true;
    }
    if (findAttr(opening, 'head')) {
      headRows.push(row);
      continue;
    }
    for (const cell of [...row.children]) {
      if (cell.type !== 'JSXElement' || !is(cell, 'StructuredListCell'))
        continue;
      const hasCheckmark =
        j(cell)
          .find(j.JSXOpeningElement)
          .filter(
            (p) =>
              p.node.name.type === 'JSXIdentifier' &&
              checkmarks.has(p.node.name.name)
          )
          .size() > 0;
      if (hasCheckmark) {
        removeChild(row, cell);
        removedCheckmark = true;
        changed = true;
      }
    }
  }

  if (removedCheckmark) {
    for (const row of headRows) {
      const cells = row.children.filter(
        (c) => c.type === 'JSXElement' && is(c, 'StructuredListCell')
      );
      const last = cells[cells.length - 1];
      if (last && findAttr(last.openingElement, 'head') && isEmptyCell(last)) {
        removeChild(row, last);
        changed = true;
      }
    }
    removeUnusedImports(j, root, ICONS, new Set(['CheckmarkFilled']));
  }

  return changed ? root.toSource(printOptions) : null;
}

module.exports = transform;
module.exports.parser = 'tsx';
