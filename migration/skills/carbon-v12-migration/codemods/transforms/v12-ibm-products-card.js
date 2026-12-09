/**
 * Copyright IBM Corp. 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Recomposes the deprecated @carbon/ibm-products ExpressiveCard and
 * ProductiveCard as the composable Card from @carbon/react (ADR 0009). In
 * v12-beta it is the preview__Card namespace export (`export * as`), whose Card
 * member carries the Header/Title/Body/Footer statics:
 *
 *   <ExpressiveCard title="T" label="L" description="D"
 *     primaryButtonText="Open" onPrimaryButtonClick={open}>
 *     body
 *   </ExpressiveCard>
 *   ->
 *   import { preview__Card, Button } from '@carbon/react';
 *   const { Card } = preview__Card;
 *   …
 *   <Card density="expressive">
 *     <Card.Header>
 *       <Card.Title label="L" description="D">T</Card.Title>
 *     </Card.Header>
 *     <Card.Body>body</Card.Body>
 *     <Card.Footer>
 *       <Button kind="primary" size="md" onClick={open}>Open</Button>
 *     </Card.Footer>
 *   </Card>
 *
 * Footer buttons keep ibm-products' rendering: secondary then primary, size
 * md, kind from primaryButtonKind/secondaryButtonKind (defaults primary and
 * secondary), and ghost for both on a ProductiveCard. ProductiveCard gets the
 * Card's default (productive) density.
 *
 * Only cards whose props all have an exact equivalent are rewritten: media,
 * pictogram, actionIcons, overflowActions, onClick/clickZone, top button
 * placement, titleSize, spread props, and boolean decorators leave the card
 * as it is (the skill reports it as not covered). The ibm-products import
 * keeps the names still used.
 */

'use strict';

const { jsxString, printOptionsFor } = require('./v12-utils');

const FROM = '@carbon/ibm-products';
const TO = '@carbon/react';
const CARDS = { ExpressiveCard: 'expressive', ProductiveCard: 'productive' };

const TITLE = ['label', 'description'];
const BUTTON = {
  Text: null, // children
  Href: 'href',
  Icon: 'renderIcon',
  Disabled: 'disabled',
};
const ALLOWED = new Set([
  'title',
  'label',
  'description',
  'className',
  'decorator',
  'slug',
  'primaryButtonText',
  'onPrimaryButtonClick',
  'primaryButtonHref',
  'primaryButtonIcon',
  'primaryButtonKind',
  'primaryButtonDisabled',
  'primaryButtonPlacement',
  'secondaryButtonText',
  'onSecondaryButtonClick',
  'secondaryButtonHref',
  'secondaryButtonIcon',
  'secondaryButtonKind',
  'secondaryButtonDisabled',
  'secondaryButtonPlacement',
]);

function transform(fileInfo, api, options = {}) {
  const j = api.jscodeshift;
  const root = j(fileInfo.source);

  const locals = {}; // local name -> 'expressive' | 'productive'
  root.find(j.ImportDeclaration, { source: { value: FROM } }).forEach((p) => {
    for (const s of p.node.specifiers ?? [])
      if (s.type === 'ImportSpecifier' && CARDS[s.imported.name])
        locals[s.local.name] = CARDS[s.imported.name];
  });
  if (!Object.keys(locals).length) return null;

  // Names the new markup needs, unless the file already binds them otherwise.
  const bound = new Set();
  root.find(j.ImportDeclaration).forEach((p) => {
    for (const s of p.node.specifiers ?? []) bound.add(s.local.name);
  });
  const coreImport = (name) => {
    let local = null;
    root.find(j.ImportDeclaration, { source: { value: TO } }).forEach((p) => {
      for (const s of p.node.specifiers ?? [])
        if (s.type === 'ImportSpecifier' && s.imported.name === name)
          local = s.local.name;
    });
    return local;
  };
  // `const { Card } = preview__Card;` binds Card; skip files that bind it.
  const cardLocal = bound.has('Card') ? null : 'Card';
  const namespaceLocal =
    coreImport('preview__Card') ??
    (bound.has('preview__Card') ? null : 'preview__Card');
  const buttonLocal =
    coreImport('Button') ?? (bound.has('Button') ? null : 'Button');
  if (!cardLocal || !namespaceLocal || !buttonLocal) return null;

  const attrValue = (a) =>
    !a.value
      ? j.jsxExpressionContainer(j.booleanLiteral(true))
      : a.value.type === 'StringLiteral' || a.value.type === 'Literal'
        ? jsxString(j, a.value.value)
        : a.value;
  const literal = (a) =>
    a?.value && (a.value.type === 'StringLiteral' || a.value.type === 'Literal')
      ? a.value.value
      : a?.value?.type === 'JSXExpressionContainer' &&
          ['StringLiteral', 'Literal'].includes(a.value.expression.type)
        ? a.value.expression.value
        : undefined;
  const asChild = (a) =>
    literal(a) !== undefined
      ? j.jsxText(String(literal(a)))
      : j.jsxExpressionContainer(a.value.expression);
  // Children on their own lines, indented under the parent (recast prints
  // built JSX on one line otherwise). Body keeps the card's own children.
  const nest = (children, indent) =>
    children.length
      ? [
          ...children.flatMap((c) => [j.jsxText(`\n${indent}  `), c]),
          j.jsxText(`\n${indent}`),
        ]
      : children;
  const el = (name, attrs, children) => {
    const id = name.includes('.')
      ? j.jsxMemberExpression(
          j.jsxIdentifier(name.split('.')[0]),
          j.jsxIdentifier(name.split('.')[1])
        )
      : j.jsxIdentifier(name);
    const selfClosing = !children?.length;
    return j.jsxElement(
      j.jsxOpeningElement(id, attrs, selfClosing),
      selfClosing ? null : j.jsxClosingElement(id),
      children ?? []
    );
  };
  const attr = (name, value) => j.jsxAttribute(j.jsxIdentifier(name), value);

  const used = new Set(); // card locals left untransformed
  let changed = 0;
  root.find(j.JSXElement).forEach((p) => {
    const name = p.node.openingElement.name;
    if (name.type !== 'JSXIdentifier' || !locals[name.name]) return;
    const density = locals[name.name];
    const attrs = p.node.openingElement.attributes;
    const byName = {};
    let ok = true;
    for (const a of attrs) {
      if (a.type !== 'JSXAttribute' || !ALLOWED.has(a.name.name)) ok = false;
      else byName[a.name.name] = a;
    }
    for (const place of ['primaryButtonPlacement', 'secondaryButtonPlacement'])
      if (byName[place] && literal(byName[place]) !== 'bottom') ok = false;
    for (const d of ['decorator', 'slug'])
      if (
        byName[d] &&
        (!byName[d].value || typeof literal(byName[d]) === 'boolean')
      )
        ok = false;
    const kindOk = (k) => !byName[k] || literal(byName[k]) !== undefined; // static kinds only
    if (!kindOk('primaryButtonKind') || !kindOk('secondaryButtonKind'))
      ok = false;
    if (!ok) {
      used.add(name.name);
      return;
    }

    const pad = ' '.repeat(p.node.loc?.start.column ?? 0);
    const rootAttrs = [];
    if (density === 'expressive')
      rootAttrs.push(attr('density', jsxString(j, 'expressive')));
    if (byName.className)
      rootAttrs.push(attr('className', attrValue(byName.className)));
    const decorator = byName.decorator ?? byName.slug;
    if (decorator) rootAttrs.push(attr('decorator', attrValue(decorator)));

    const children = [];
    if (byName.title || TITLE.some((t) => byName[t])) {
      const titleAttrs = TITLE.filter((t) => byName[t]).map((t) =>
        attr(t, attrValue(byName[t]))
      );
      children.push(
        el(
          `${cardLocal}.Header`,
          [],
          nest(
            [
              el(
                `${cardLocal}.Title`,
                titleAttrs,
                byName.title ? [asChild(byName.title)] : []
              ),
            ],
            `${pad}  `
          )
        )
      );
    }
    const body = p.node.children.filter(
      (c) => !(c.type === 'JSXText' && !c.value.trim())
    );
    if (body.length)
      children.push(el(`${cardLocal}.Body`, [], p.node.children));

    const buttons = [];
    for (const which of ['secondary', 'primary']) {
      const text = byName[`${which}ButtonText`];
      if (!text) continue;
      const kind =
        density === 'productive'
          ? 'ghost'
          : (literal(byName[`${which}ButtonKind`]) ?? which);
      const bAttrs = [
        attr('kind', jsxString(j, kind)),
        attr('size', jsxString(j, 'md')),
      ];
      const click =
        byName[`on${which[0].toUpperCase()}${which.slice(1)}ButtonClick`];
      if (click) bAttrs.push(attr('onClick', attrValue(click)));
      for (const [suffix, prop] of Object.entries(BUTTON)) {
        if (!prop) continue;
        const a = byName[`${which}Button${suffix}`];
        if (a) bAttrs.push(attr(prop, attrValue(a)));
      }
      buttons.push(el(buttonLocal, bAttrs, [asChild(text)]));
    }
    if (buttons.length)
      children.push(el(`${cardLocal}.Footer`, [], nest(buttons, `${pad}  `)));

    j(p).replaceWith(el(cardLocal, rootAttrs, nest(children, pad)));
    changed += 1;
  });
  if (!changed) return null;

  // Names still referenced outside JSX (e.g. in tests or types) stay imported.
  root.find(j.Identifier).forEach((p) => {
    if (locals[p.node.name] && p.parent.node.type !== 'ImportSpecifier')
      used.add(p.node.name);
  });
  root.find(j.ImportDeclaration, { source: { value: FROM } }).forEach((p) => {
    p.node.specifiers = p.node.specifiers.filter(
      (s) =>
        !(
          s.type === 'ImportSpecifier' &&
          locals[s.local.name] &&
          !used.has(s.local.name)
        )
    );
    if (!p.node.specifiers.length) j(p).remove();
  });

  const wanted = [];
  if (!coreImport('preview__Card'))
    wanted.push(j.importSpecifier(j.identifier('preview__Card')));
  if (!coreImport('Button'))
    wanted.push(j.importSpecifier(j.identifier('Button')));
  if (wanted.length) {
    const existing = root
      .find(j.ImportDeclaration, { source: { value: TO } })
      .filter(
        (p) =>
          p.node.importKind !== 'type' &&
          p.node.specifiers.every((s) => s.type === 'ImportSpecifier')
      )
      .paths()[0];
    if (existing) existing.node.specifiers.push(...wanted);
    else {
      const decl = j.importDeclaration(wanted, j.literal(TO));
      const imports = root.find(j.ImportDeclaration).paths();
      if (imports.length) j(imports[imports.length - 1]).insertAfter(decl);
      else root.get().node.program.body.unshift(decl);
    }
  }
  const body = root.get().node.program.body;
  let last = -1;
  body.forEach((n, i) => {
    if (n.type === 'ImportDeclaration') last = i;
  });
  const destructure = j(`const { Card } = ${namespaceLocal};`)
    .find(j.VariableDeclaration)
    .get().node;
  body.splice(last + 1, 0, destructure);
  return root.toSource(
    options.printOptions || printOptionsFor(fileInfo.source)
  );
}

module.exports = transform;
module.exports.parser = 'tsx';
