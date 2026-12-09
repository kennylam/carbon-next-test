/**
 * Copyright IBM Corp. 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Moves OverflowMenu usage to the v12 (Menu-based) API. Replaces
 * enable-v12-overflowmenu, and never adds a FeatureFlags wrapper.
 *
 * Items: every OverflowMenuItem in the file (also inside .map() and
 * conditionals) becomes MenuItem: itemText -> label, isDelete ->
 * kind="danger", hasDivider -> a MenuItemDivider before it, wrapperClassName
 * merged into className. Props MenuItem doesn't have a use for (requireTitle,
 * index, closeMenu, handleOverflowMenuItemFocus) are dropped; every other
 * prop (data-*, aria-*, id, key, handlers) is kept.
 *
 * Trigger, the same mapping v12's OverflowMenu applies at run time
 * (packages/react/src/components/OverflowMenu/index.tsx):
 *   label = label ?? iconDescription ?? aria-label ?? ariaLabel
 *   menuAlignment = `${direction === 'top' ? 'top' : 'bottom'}-${flipped ? 'end' : 'start'}`
 *   align -> tooltipAlignment (deprecated values mapped), autoAlign ->
 *   tooltipAutoAlign, defaultOpen -> tooltipDefaultOpen, enterDelayMs ->
 *   tooltipEnterDelayMs, leaveDelayMs -> tooltipLeaveDelayMs.
 *
 * Props with no v12 equivalent (onOpen, onClose, open, focusTrap,
 * menuOptionsClass, …) are left in place unless named in --remove
 * (comma-separated) or --removeUnsupported=true: dropping them changes
 * behaviour, so the user decides.
 */

'use strict';

const {
  printOptionsFor,
  carbonImports,
  componentOf,
  attrName,
  findAttr,
  staticValue,
  jsxString,
  stringAttr,
  renameAttr,
  removeUnusedImports,
  addNamedImports,
  CARBON_REACT,
} = require('./v12-utils');

const ALIGN = {
  'top-left': 'top-start',
  'top-right': 'top-end',
  'bottom-left': 'bottom-start',
  'bottom-right': 'bottom-end',
  'left-bottom': 'left-end',
  'left-top': 'left-start',
  'right-bottom': 'right-end',
  'right-top': 'right-start',
};

const TOOLTIP_RENAMES = {
  autoAlign: 'tooltipAutoAlign',
  defaultOpen: 'tooltipDefaultOpen',
  enterDelayMs: 'tooltipEnterDelayMs',
  leaveDelayMs: 'tooltipLeaveDelayMs',
};
const LABEL_SOURCES = ['iconDescription', 'aria-label', 'ariaLabel'];
const UNSUPPORTED = [
  'focusTrap',
  'iconClass',
  'innerRef',
  'menuOffset',
  'menuOffsetFlip',
  'menuOptionsClass',
  'onClose',
  'onOpen',
  'open',
  'selectorPrimaryFocus',
];
const ITEM_DROPPED = new Set([
  'requireTitle',
  'index',
  'closeMenu',
  'handleOverflowMenuItemFocus',
]);

const truthy = (v) => !v.dynamic && !!v.literal;

function asExpression(j, attr) {
  if (attr.value == null) return j.booleanLiteral(true);
  if (attr.value.type === 'JSXExpressionContainer')
    return attr.value.expression;
  return attr.value; // string literal
}

function transformTrigger(j, opening, removeSet) {
  let changed = false;
  const drop = (attr) => {
    opening.attributes = opening.attributes.filter((a) => a !== attr);
    changed = true;
  };

  // label
  const sources = LABEL_SOURCES.map((n) => findAttr(opening, n)).filter(
    Boolean
  );
  if (sources.length) {
    if (!findAttr(opening, 'label')) {
      const from = sources[0];
      const label = j.jsxAttribute(j.jsxIdentifier('label'), from.value);
      opening.attributes.splice(opening.attributes.indexOf(from), 0, label);
    }
    sources.forEach(drop);
  }

  // menuAlignment
  const direction = findAttr(opening, 'direction');
  const flipped = findAttr(opening, 'flipped');
  if (direction || flipped) {
    if (!findAttr(opening, 'menuAlignment')) {
      const d = direction ? staticValue(direction) : { literal: 'bottom' };
      const f = flipped ? staticValue(flipped) : { literal: false };
      let value;
      if (!d.dynamic && !f.dynamic) {
        const side = d.literal === 'top' ? 'top' : 'bottom';
        const alignment = f.literal ? 'end' : 'start';
        const placement = `${side}-${alignment}`;
        if (placement !== 'bottom-start') value = jsxString(j, placement);
      } else {
        const side = d.dynamic
          ? j.conditionalExpression(
              j.binaryExpression(
                '===',
                asExpression(j, direction),
                j.stringLiteral('top')
              ),
              j.stringLiteral('top'),
              j.stringLiteral('bottom')
            )
          : j.stringLiteral(d.literal === 'top' ? 'top' : 'bottom');
        const alignment = f.dynamic
          ? j.conditionalExpression(
              asExpression(j, flipped),
              j.stringLiteral('end'),
              j.stringLiteral('start')
            )
          : j.stringLiteral(f.literal ? 'end' : 'start');
        value = j.jsxExpressionContainer(
          j.templateLiteral(
            [
              j.templateElement({ raw: '', cooked: '' }, false),
              j.templateElement({ raw: '-', cooked: '-' }, false),
              j.templateElement({ raw: '', cooked: '' }, true),
            ],
            [side, alignment]
          )
        );
      }
      if (value) {
        const anchor = direction ?? flipped;
        opening.attributes.splice(
          opening.attributes.indexOf(anchor),
          0,
          j.jsxAttribute(j.jsxIdentifier('menuAlignment'), value)
        );
      }
    }
    [direction, flipped].filter(Boolean).forEach(drop);
  }

  // tooltip props
  const align = findAttr(opening, 'align');
  if (align && !findAttr(opening, 'tooltipAlignment')) {
    renameAttr(j, align, 'tooltipAlignment');
    const v = staticValue(align);
    if (!v.dynamic && Object.hasOwn(ALIGN, v.literal))
      align.value = jsxString(j, ALIGN[v.literal]);
    changed = true;
  }
  for (const [from, to] of Object.entries(TOOLTIP_RENAMES)) {
    const attr = findAttr(opening, from);
    if (attr && !findAttr(opening, to)) {
      renameAttr(j, attr, to);
      changed = true;
    }
  }

  // props with no v12 equivalent: only when the user chose to remove them
  for (const name of UNSUPPORTED) {
    const attr = findAttr(opening, name);
    if (attr && removeSet.has(name)) drop(attr);
  }
  return changed;
}

const isChildOfJsx = (path) =>
  path.parent.node.type === 'JSXElement' ||
  path.parent.node.type === 'JSXFragment';

/**
 * Whether an OverflowMenuItem can be converted: MenuItem's label must be a
 * string, and a divider needs a sibling slot (an item returned from .map()
 * would need a keyed fragment).
 */
function canConvert(path) {
  const opening = path.node.openingElement;
  const itemText = findAttr(opening, 'itemText');
  if (
    itemText?.value?.type === 'JSXExpressionContainer' &&
    /^JSX/.test(itemText.value.expression.type)
  )
    return false;
  const hasDivider = findAttr(opening, 'hasDivider');
  const divider = hasDivider ? staticValue(hasDivider) : null;
  if (divider && (truthy(divider) || divider.dynamic) && !isChildOfJsx(path))
    return false;
  return true;
}

/** Converts one OverflowMenuItem element (canConvert(path) is true). */
function transformItem(j, path, names) {
  const el = path.node;
  const opening = el.openingElement;
  const hasDivider = findAttr(opening, 'hasDivider');
  const divider = hasDivider ? staticValue(hasDivider) : null;

  const out = [];
  const classNames = [];
  for (const attr of opening.attributes) {
    const name = attrName(attr);
    if (attr.type === 'JSXSpreadAttribute') out.push(attr);
    else if (name === 'itemText') {
      renameAttr(j, attr, 'label');
      out.push(attr);
    } else if (name === 'isDelete') {
      const v = staticValue(attr);
      if (v.dynamic)
        out.push(
          j.jsxAttribute(
            j.jsxIdentifier('kind'),
            j.jsxExpressionContainer(
              j.conditionalExpression(
                asExpression(j, attr),
                j.stringLiteral('danger'),
                j.identifier('undefined')
              )
            )
          )
        );
      else if (v.literal) out.push(stringAttr(j, 'kind', 'danger'));
    } else if (name === 'className' || name === 'wrapperClassName')
      classNames.push(attr);
    else if (name === 'hasDivider' || ITEM_DROPPED.has(name)) continue;
    else out.push(attr);
  }

  if (classNames.length === 1) {
    renameAttr(j, classNames[0], 'className');
    out.push(classNames[0]);
  } else if (classNames.length > 1) {
    const values = classNames.map(staticValue);
    const value = values.every((v) => !v.dynamic)
      ? jsxString(
          j,
          values
            .map((v) => v.literal)
            .filter(Boolean)
            .join(' ')
        )
      : j.jsxExpressionContainer(
          j.callExpression(
            j.memberExpression(
              j.callExpression(
                j.memberExpression(
                  j.arrayExpression(classNames.map((a) => asExpression(j, a))),
                  j.identifier('filter')
                ),
                [j.identifier('Boolean')]
              ),
              j.identifier('join')
            ),
            [j.stringLiteral(' ')]
          )
        );
    out.push(j.jsxAttribute(j.jsxIdentifier('className'), value));
  }

  opening.name = j.jsxIdentifier('MenuItem');
  opening.attributes = out;
  if (el.closingElement) el.closingElement.name = j.jsxIdentifier('MenuItem');
  names.add('MenuItem');

  if (divider && (truthy(divider) || divider.dynamic)) {
    const dividerEl = j.jsxElement(
      j.jsxOpeningElement(j.jsxIdentifier('MenuItemDivider'), [], true),
      null,
      []
    );
    const node = divider.dynamic
      ? j.jsxExpressionContainer(
          j.logicalExpression('&&', asExpression(j, hasDivider), dividerEl)
        )
      : dividerEl;
    const siblings = path.parent.node.children;
    const i = siblings.indexOf(el);
    const indent =
      siblings[i - 1]?.type === 'JSXText'
        ? siblings[i - 1].value.slice(siblings[i - 1].value.lastIndexOf('\n'))
        : '\n';
    siblings.splice(i, 0, node, j.jsxText(indent));
    names.add('MenuItemDivider');
  }
}

function transform(fileInfo, api, options) {
  const j = api.jscodeshift;
  const root = j(fileInfo.source);
  const printOptions = options.printOptions || printOptionsFor(fileInfo.source);
  const locals = carbonImports(j, root);
  if (
    ![...locals.values()].some(
      (n) => n === 'OverflowMenu' || n === 'OverflowMenuItem'
    )
  )
    return null;

  const removeSet = new Set(
    options.removeUnsupported === true || options.removeUnsupported === 'true'
      ? UNSUPPORTED
      : String(options.remove ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
  );

  const isItem = (path) =>
    componentOf(path.node, locals) === 'OverflowMenuItem';
  const items = [];
  root.find(j.JSXElement).forEach((path) => {
    if (isItem(path)) items.push(path);
  });
  // A menu with an item that can't be converted is left whole: half a v12
  // menu doesn't work. The skill reports it as not covered.
  const skipped = new Set();
  root.find(j.JSXElement).forEach((path) => {
    if (componentOf(path.node, locals) !== 'OverflowMenu') return;
    const inside = j(path).find(j.JSXElement).filter(isItem).paths();
    if (inside.every(canConvert)) return;
    skipped.add(path.node);
    inside.forEach((p) => skipped.add(p.node));
  });

  let changed = false;
  const names = new Set();
  root.find(j.JSXElement).forEach((path) => {
    if (
      componentOf(path.node, locals) === 'OverflowMenu' &&
      !skipped.has(path.node)
    )
      changed =
        transformTrigger(j, path.node.openingElement, removeSet) || changed;
  });
  // Items: deepest first so splicing dividers doesn't shift unvisited paths.
  for (const path of items.reverse()) {
    if (skipped.has(path.node) || !canConvert(path)) continue;
    transformItem(j, path, names);
    changed = true;
  }
  if (!changed) return null;

  addNamedImports(j, root, CARBON_REACT, [...names].sort());
  removeUnusedImports(j, root, CARBON_REACT, new Set(['OverflowMenuItem']));
  return root.toSource(printOptions);
}

module.exports = transform;
module.exports.parser = 'tsx';
module.exports.UNSUPPORTED = UNSUPPORTED;
module.exports.TOOLTIP_RENAMES = TOOLTIP_RENAMES;
module.exports.LABEL_SOURCES = LABEL_SOURCES;
