/**
 * Copyright IBM Corp. 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * v12 turns every v12 flag on: with `enable-v12-release` (on by default in
 * @carbon/react v12), FeatureFlagScope.enabled() returns true for any
 * `enable-v12-*` flag (and `enable-focus-wrap-without-sentinels`), whatever
 * the app sets. So:
 *
 * - `<FeatureFlags>`: v12 flags set to true (in `flags={{…}}` or as
 *   `enableV12*` props) are removed; a FeatureFlags left with no flags is
 *   replaced by its children. `enable-v12-release` set to true is removed too.
 * - `useFeatureFlag('enable-v12-…')` becomes `true`; a `const` holding it is
 *   inlined, and the conditions it decides (`?:`, `&&`, `||`, `!`, `if`) keep
 *   the v12 branch only. Literal conditions elsewhere in the file are left.
 *
 * A v12 flag set to false or a non-static value has no effect in v12 (and
 * `enable-v12-release: false` turns v12 behaviour off in that scope). Those
 * are left in place unless named in --remove (comma-separated flag names).
 */

'use strict';

const {
  printOptionsFor,
  carbonImports,
  attrName,
  isReferenced,
  removeUnusedImports,
} = require('./v12-utils');

const RELEASE = 'enable-v12-release';
const UNPREFIXED = new Set(['enable-focus-wrap-without-sentinels']);

/** Flags v12 turns on (FeatureFlagScope's isV12Flag), plus the release flag. */
function isV12Flag(name) {
  return (
    typeof name === 'string' &&
    (name.startsWith('enable-v12-') || UNPREFIXED.has(name))
  );
}

/** `enableV12DynamicFloatingStyles` -> `enable-v12-dynamic-floating-styles`. */
function flagOfProp(prop) {
  return prop
    .replace(/([a-z])([A-Z0-9])/g, '$1-$2')
    .replace(/([0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();
}

/** The literal value of an expression node: true/false, else undefined. */
function boolOf(node) {
  if (!node) return undefined;
  if (node.type === 'BooleanLiteral') return node.value;
  if (node.type === 'Literal' && typeof node.value === 'boolean')
    return node.value;
  return undefined;
}

function keyName(prop) {
  if (prop.computed) return null;
  const k = prop.key;
  if (k.type === 'Identifier') return k.name;
  if (k.type === 'StringLiteral' || k.type === 'Literal') return k.value;
  return null;
}

function transform(fileInfo, api, options = {}) {
  const j = api.jscodeshift;
  const root = j(fileInfo.source);
  const locals = carbonImports(j, root);
  const local = (name) =>
    [...locals].find(([, imported]) => imported === name)?.[0];
  const remove = new Set(
    String(options.remove ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  // Carbon imports in use now; any the folding leaves unused are removed.
  const usedBefore = new Set(
    [...locals]
      .filter(([localName]) => isReferenced(j, root, localName))
      .map(([, imported]) => imported)
  );
  // Remove a flag set to `value`: v12 flags at true; the rest only if named.
  const drop = (flag, value) =>
    isV12Flag(flag) && (value === true || remove.has(flag));
  let changed = false;

  // <FeatureFlags>
  const featureFlags = local('FeatureFlags');
  if (featureFlags) {
    root
      .find(j.JSXElement, {
        openingElement: { name: { type: 'JSXIdentifier', name: featureFlags } },
      })
      .paths()
      .reverse() // inner elements first, so unwrapping nests correctly
      .forEach((path) => {
        const opening = path.node.openingElement;
        opening.attributes = opening.attributes.filter((attr) => {
          const name = attrName(attr);
          if (name === 'flags') {
            const obj = attr.value?.expression;
            if (obj?.type !== 'ObjectExpression') return true;
            obj.properties = obj.properties.filter((p) => {
              if (p.type !== 'ObjectProperty' && p.type !== 'Property')
                return true;
              const flag = keyName(p);
              if (!drop(flag, boolOf(p.value))) return true;
              changed = true;
              return false;
            });
            if (obj.properties.length) return true;
            changed = true;
            return false;
          }
          if (!name || !/^enable[A-Z]/.test(name)) return true;
          const value =
            attr.value == null ? true : boolOf(attr.value.expression);
          if (!drop(flagOfProp(name), value)) return true;
          changed = true;
          return false;
        });
        if (opening.attributes.some((a) => attrName(a) !== 'key')) return;
        unwrap(j, path);
        changed = true;
      });
  }

  // useFeatureFlag('enable-v12-…')
  const hook = local('useFeatureFlag');
  if (hook) {
    const folded = new Set();
    root
      .find(j.CallExpression, { callee: { type: 'Identifier', name: hook } })
      .filter((p) => {
        const [arg] = p.node.arguments;
        const flag =
          arg && (arg.type === 'StringLiteral' || arg.type === 'Literal')
            ? arg.value
            : null;
        return isV12Flag(flag);
      })
      .forEach((p) => {
        const lit = j.booleanLiteral(true);
        folded.add(lit);
        j(p).replaceWith(lit);
        changed = true;
      });
    inlineConsts(j, root, folded);
    fold(j, root, folded);
  }

  if (!changed) return null;
  removeUnusedImports(
    j,
    root,
    '@carbon/react',
    new Set([...usedBefore, 'FeatureFlags', 'useFeatureFlag'])
  );
  return root.toSource(printOptionsFor(fileInfo.source));
}

/** Replaces a JSX element with its children. */
function unwrap(j, path) {
  const parent = path.parent.node;
  if (parent.type === 'JSXElement' || parent.type === 'JSXFragment') {
    // Keep the inner line breaks between children; drop the outer ones.
    const inner = [...path.node.children];
    while (inner.length && isBlank(inner[0])) inner.shift();
    while (inner.length && isBlank(inner.at(-1))) inner.pop();
    if (inner.length) j(path).replaceWith(inner);
    else j(path).remove();
    return;
  }
  const children = path.node.children.filter((c) => !isBlank(c));
  if (children.length === 1 && children[0].type === 'JSXElement') {
    j(path).replaceWith(children[0]);
    return;
  }
  if (
    children.length === 1 &&
    children[0].type === 'JSXExpressionContainer' &&
    children[0].expression.type !== 'JSXEmptyExpression'
  ) {
    j(path).replaceWith(children[0].expression);
    return;
  }
  j(path).replaceWith(
    j.jsxFragment(j.jsxOpeningFragment(), j.jsxClosingFragment(), children)
  );
}

/**
 * Replaces a folded condition with the branch it keeps: without the
 * parentheses the branch had, and as a plain JSX child where it is one.
 */
function replaceKept(j, path, node) {
  if (node.extra?.parenthesized) {
    const { parenthesized, parenStart, ...extra } = node.extra;
    node.extra = extra;
  }
  const container = path.parent;
  if (
    (node.type === 'JSXElement' || node.type === 'JSXFragment') &&
    container.node.type === 'JSXExpressionContainer' &&
    ['JSXElement', 'JSXFragment'].includes(container.parent.node.type)
  )
    j(container).replaceWith(node);
  else j(path).replaceWith(node);
}

const isBlank = (c) => c.type === 'JSXText' && !c.value.trim();

/** `const x = <folded true>` -> every reference to x becomes the literal. */
function inlineConsts(j, root, folded) {
  root
    .find(j.VariableDeclarator)
    .filter(
      (p) =>
        p.node.id.type === 'Identifier' &&
        folded.has(p.node.init) &&
        p.parent.node.kind === 'const'
    )
    .forEach((p) => {
      const name = p.node.id.name;
      const scope = p.scope;
      const refs = j(scope.path)
        .find(j.Identifier, { name })
        .filter(
          (r) =>
            r.node !== p.node.id && r.scope.lookup(name) === scope && !isKey(r)
        );
      refs.forEach((r) => {
        const lit = j.booleanLiteral(true);
        folded.add(lit);
        if (r.parent.node.type === 'JSXExpressionContainer')
          r.parent.node.expression = lit;
        else j(r).replaceWith(lit);
      });
      // prune() also drops the declaration once it has no declarators.
      j(p).remove();
    });
}

function isKey(p) {
  const parent = p.parent.node;
  return (
    ((parent.type === 'MemberExpression' ||
      parent.type === 'OptionalMemberExpression') &&
      parent.property === p.node &&
      !parent.computed) ||
    ((parent.type === 'ObjectProperty' || parent.type === 'Property') &&
      parent.key === p.node &&
      !parent.computed &&
      !parent.shorthand)
  );
}

/** Folds conditions decided by a literal in `folded`, until none is left. */
function fold(j, root, folded) {
  const val = (n) => (folded.has(n) ? boolOf(n) : undefined);
  const mark = (n) => (folded.add(n), n);
  let again = true;
  while (again) {
    again = false;
    root.find(j.UnaryExpression, { operator: '!' }).forEach((p) => {
      const v = val(p.node.argument);
      if (v === undefined) return;
      j(p).replaceWith(mark(j.booleanLiteral(!v)));
      again = true;
    });
    root.find(j.ConditionalExpression).forEach((p) => {
      const v = val(p.node.test);
      if (v === undefined) return;
      replaceKept(j, p, v ? p.node.consequent : p.node.alternate);
      again = true;
    });
    root.find(j.LogicalExpression).forEach((p) => {
      const v = val(p.node.left);
      if (v === undefined || !['&&', '||'].includes(p.node.operator)) return;
      const keepRight = p.node.operator === '&&' ? v : !v;
      replaceKept(j, p, keepRight ? p.node.right : p.node.left);
      again = true;
    });
    root.find(j.IfStatement).forEach((p) => {
      const v = val(p.node.test);
      if (v === undefined) return;
      const branch = v ? p.node.consequent : p.node.alternate;
      if (!branch) j(p).remove();
      else if (
        branch.type === 'BlockStatement' &&
        Array.isArray(p.parent.node.body)
      )
        j(p).replaceWith(branch.body);
      else j(p).replaceWith(branch);
      again = true;
    });
    // {false} left as a JSX child renders nothing.
    root.find(j.JSXExpressionContainer).forEach((p) => {
      const v = val(p.node.expression);
      if (v !== false) return;
      const parent = p.parent.node;
      if (parent.type !== 'JSXElement' && parent.type !== 'JSXFragment') return;
      // Take the line break before it too, so no blank line is left.
      const i = parent.children.indexOf(p.node);
      const before = parent.children[i - 1];
      if (before && isBlank(before) && before.value.includes('\n'))
        parent.children.splice(i - 1, 2);
      else parent.children.splice(i, 1);
      again = true;
    });
  }
}

module.exports = transform;
module.exports.parser = 'tsx';
module.exports.isV12Flag = isV12Flag;
module.exports.flagOfProp = flagOfProp;
module.exports.RELEASE = RELEASE;
