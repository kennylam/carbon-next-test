/**
 * Copyright IBM Corp. 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Keeps the close button of a monolithic @carbon/ibm-products Tearsheet as it
 * was. Runs before ibm-products-update-tearsheet, which moves hideCloseButton
 * to Tearsheet.Header but leaves hasCloseIcon on the root, where @carbon/react
 * has no such prop.
 *
 * ibm-products shows the close icon when `hasCloseIcon ?? !actions?.length`
 * (passive tearsheets get one, transactional ones don't); @carbon/react's
 * Tearsheet.Header shows it unless hideCloseButton is set. So:
 *
 *   hasCloseIcon / hasCloseIcon={true}  -> (removed)
 *   hasCloseIcon={false}                -> hideCloseButton
 *   hasCloseIcon={open}                 -> hideCloseButton={!(open ?? <passive>)}
 *   (absent) with non-empty actions     -> hideCloseButton
 *   (absent) with actions={list}        -> hideCloseButton={!!list?.length}
 *   (absent) without actions            -> (nothing)
 *
 * Elements that already have hideCloseButton, spread props, or composable
 * children are left alone.
 */

'use strict';

const { printOptionsFor } = require('./v12-utils');

const FROM = '@carbon/ibm-products';
const COMPOSABLE = ['Header', 'Body', 'Footer', 'Influencer', 'NavigationBar'];

function transform(fileInfo, api, options = {}) {
  const j = api.jscodeshift;
  const root = j(fileInfo.source);

  const locals = new Set();
  root.find(j.ImportDeclaration, { source: { value: FROM } }).forEach((p) => {
    for (const s of p.node.specifiers ?? [])
      if (s.type === 'ImportSpecifier' && s.imported.name === 'Tearsheet')
        locals.add(s.local.name);
  });
  if (!locals.size) return null;

  const boolLiteral = (a) => {
    if (!a.value) return true;
    const e =
      a.value.type === 'JSXExpressionContainer' ? a.value.expression : null;
    return e &&
      (e.type === 'BooleanLiteral' ||
        (e.type === 'Literal' && typeof e.value === 'boolean'))
      ? e.value
      : undefined;
  };
  const expr = (a) =>
    a.value?.type === 'JSXExpressionContainer' ? a.value.expression : null;
  const src = (node) => j(node).toSource();

  let changed = 0;
  root.find(j.JSXElement).forEach((p) => {
    const open = p.node.openingElement;
    if (open.name.type !== 'JSXIdentifier' || !locals.has(open.name.name))
      return;
    const composable = p.node.children?.some(
      (c) =>
        c.type === 'JSXElement' &&
        c.openingElement.name.type === 'JSXMemberExpression' &&
        COMPOSABLE.includes(c.openingElement.name.property.name)
    );
    const attrs = open.attributes;
    if (composable || attrs.some((a) => a.type !== 'JSXAttribute')) return;
    const find = (n) => attrs.find((a) => a.name.name === n);
    if (find('hideCloseButton')) return;
    const has = find('hasCloseIcon');
    const actions = find('actions');

    // The passive test (no actions) as source text, or a constant.
    let passive = true;
    if (actions) {
      const e = expr(actions);
      if (e?.type === 'ArrayExpression') passive = e.elements.length === 0;
      else if (e) passive = `!${src(e)}?.length`;
      else passive = false; // a string: truthy, has length
    }

    // hide: false (nothing), true (bare prop) or an expression string.
    let hide;
    if (has) {
      const v = boolLiteral(has);
      if (v !== undefined) hide = !v;
      else {
        const e = expr(has);
        if (!e) return; // not a boolean; leave it for the report
        hide = `!(${src(e)} ?? ${passive})`;
      }
    } else if (passive === true) hide = false;
    else if (passive === false) hide = true;
    else hide = `!${passive}`; // !!list?.length

    const next = attrs.filter((a) => a !== has);
    if (hide === true)
      next.push(j.jsxAttribute(j.jsxIdentifier('hideCloseButton')));
    else if (typeof hide === 'string')
      next.push(
        j.jsxAttribute(
          j.jsxIdentifier('hideCloseButton'),
          j.jsxExpressionContainer(
            j(`${hide};`).find(j.ExpressionStatement).get().node.expression
          )
        )
      );
    if (has || hide)
      p.node.openingElement = j.jsxOpeningElement(
        open.name,
        next,
        open.selfClosing
      );
    if (has || hide) changed += 1;
  });
  if (!changed) return null;
  return root.toSource(
    options.printOptions || printOptionsFor(fileInfo.source)
  );
}

module.exports = transform;
module.exports.parser = 'tsx';
