/**
 * Copyright IBM Corp. 2026
 *
 * This source code is licensed under the Apache-2.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * Replaces props and prop values that v11 deprecated, where the replacement
 * is exact: renames, props the component ignores, and deprecated values with
 * a fixed mapping. Anything that needs a decision (a dynamic value, a prop
 * with no one-to-one replacement) is left as it is.
 *
 * `light` and `slug` are handled by refactor-light-to-layer and
 * slug-prop-to-decorator-prop; OverflowMenu by v12-overflowmenu.
 *
 * Before:  <Dropdown ariaLabel="Status" /> <Toggletip align="top-left" caret />
 * After:   <Dropdown aria-label="Status" /> <Toggletip align="top-start" />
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
} = require('./v12-utils');

/** Popover alignment: packages/react/src/tools/mapPopoverAlign.ts */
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

/*
 * Actions:
 *   rename:   new prop name. `preferDeprecated`: when both are set, the
 *             component reads the deprecated one, so its value is kept.
 *   remove:   true, or the literal values for which removing is a no-op.
 *   values:   literal value map (dynamic values are left alone).
 *   special:  a named handler below.
 */
const ARIA_LABEL = { rename: 'aria-label', preferDeprecated: true };
const CARET = { remove: true };
const ALIGN_VALUES = { values: ALIGN };
const AI_LABEL = {
  aiTextLabel: { rename: 'textLabel' },
  slugLabel: { rename: 'ariaLabel' },
  caret: CARET,
  align: ALIGN_VALUES,
};
const TREE_NODE_INTERNAL = { remove: true };

const TABLE = {
  AILabel: AI_LABEL,
  preview__Slug: AI_LABEL,
  unstable__Slug: AI_LABEL,
  AccordionItem: { renderExpando: { rename: 'renderToggle' } },
  ActionableNotification: {
    ariaLabel: ARIA_LABEL,
    hasFocus: { remove: [true] },
  },
  Callout: { kind: { values: { error: 'warning', success: 'info' } } },
  CodeSnippet: { ariaLabel: ARIA_LABEL, align: ALIGN_VALUES },
  ComboBox: { ariaLabel: ARIA_LABEL },
  ComboButton: { tooltipAlignment: ALIGN_VALUES },
  Copy: { align: ALIGN_VALUES },
  CopyButton: { align: ALIGN_VALUES },
  DataTable: { render: { special: 'renderToChildren' } },
  DefinitionTooltip: { tooltipText: { rename: 'definition' } },
  Dropdown: { ariaLabel: ARIA_LABEL },
  ExpandableSearch: { role: { remove: ['searchbox'] } },
  FileUploaderButton: { tabIndex: { remove: [0, '0'] } },
  FileUploaderDropContainer: {
    role: { remove: ['button'] },
    tabIndex: { remove: [0, '0'] },
  },
  HeaderMenu: { isCurrentPage: { rename: 'isActive' } },
  HeaderMenuItem: {
    element: { rename: 'as' },
    isCurrentPage: { rename: 'isActive' },
  },
  HeaderName: { element: { rename: 'as' } },
  IconButton: { align: ALIGN_VALUES },
  InlineCheckbox: { ariaLabel: ARIA_LABEL },
  Loading: { id: { remove: true } },
  Menu: { mode: { remove: true } },
  NotificationButton: { ariaLabel: ARIA_LABEL },
  Popover: { caret: CARET, align: ALIGN_VALUES },
  Search: { role: { remove: ['searchbox'] } },
  SearchSkeleton: { small: { special: 'smallToSize' } },
  SelectableTile: { name: { remove: true }, value: { remove: true } },
  SideNavLink: { element: { rename: 'as' } },
  StructuredListInput: {
    defaultChecked: { remove: true },
    value: { remove: true },
  },
  StructuredListRow: { label: { remove: true } },
  StructuredListWrapper: { ariaLabel: ARIA_LABEL },
  TableExpandHeader: { enableExpando: { rename: 'enableToggle' } },
  TableSelectAll: { ariaLabel: ARIA_LABEL },
  TableSelectRow: { ariaLabel: ARIA_LABEL },
  TableToolbar: { ariaLabel: ARIA_LABEL },
  ToastNotification: { ariaLabel: ARIA_LABEL },
  Toggletip: { caret: CARET, align: ALIGN_VALUES },
  TreeNode: {
    active: TREE_NODE_INTERNAL,
    depth: TREE_NODE_INTERNAL,
    onNodeFocusEvent: TREE_NODE_INTERNAL,
    onTreeSelect: TREE_NODE_INTERNAL,
    selected: TREE_NODE_INTERNAL,
  },
};

const sameLiteral = (allowed, value) =>
  allowed.some((a) => a === value || String(a) === String(value));

/**
 * Whether this transform rewrites `component[prop]` with this value.
 * `value` is staticValue()'s shape. Used by the skill's audit.
 */
function covers(component, prop, value, element) {
  const action = TABLE[component]?.[prop];
  if (!action) return false;
  if (action.rename) {
    const other = element?.attrs?.some((a) => a.name === action.rename);
    return !other || !!action.preferDeprecated;
  }
  if (action.remove === true) return true;
  if (Array.isArray(action.remove))
    return !value.dynamic && sameLiteral(action.remove, value.literal);
  if (action.values)
    return !value.dynamic && Object.hasOwn(action.values, value.literal);
  if (action.special === 'smallToSize') return !value.dynamic;
  if (action.special === 'renderToChildren')
    return !!value.dynamic && !element?.hasChildren;
  return false;
}

function transform(fileInfo, api, options) {
  const j = api.jscodeshift;
  const root = j(fileInfo.source);
  const printOptions = options.printOptions || printOptionsFor(fileInfo.source);
  const locals = carbonImports(j, root);
  if (!locals.size) return null;

  let changed = false;
  root.find(j.JSXElement).forEach((path) => {
    const component = componentOf(path.node, locals);
    const actions = component && TABLE[component];
    if (!actions) return;
    const opening = path.node.openingElement;

    for (const attr of [...opening.attributes]) {
      const name = attrName(attr);
      const action = name && actions[name];
      if (!action) continue;
      const value = staticValue(attr);

      if (action.rename) {
        const existing = findAttr(opening, action.rename);
        if (existing) {
          if (!action.preferDeprecated) continue;
          opening.attributes = opening.attributes.filter((a) => a !== existing);
        }
        renameAttr(j, attr, action.rename);
        changed = true;
      } else if (action.remove) {
        if (
          action.remove === true ||
          (!value.dynamic && sameLiteral(action.remove, value.literal))
        ) {
          opening.attributes = opening.attributes.filter((a) => a !== attr);
          changed = true;
        }
      } else if (action.values) {
        if (!value.dynamic && Object.hasOwn(action.values, value.literal)) {
          attr.value = jsxString(j, action.values[value.literal]);
          changed = true;
        }
      } else if (action.special === 'smallToSize') {
        if (value.dynamic) continue;
        const i = opening.attributes.indexOf(attr);
        opening.attributes.splice(
          i,
          1,
          ...(value.literal === true && !findAttr(opening, 'size')
            ? [stringAttr(j, 'size', 'sm')]
            : [])
        );
        changed = true;
      } else if (action.special === 'renderToChildren') {
        const hasChildren = path.node.children.some(
          (c) => c.type !== 'JSXText' || c.value.trim()
        );
        if (
          hasChildren ||
          !attr.value ||
          attr.value.type !== 'JSXExpressionContainer'
        )
          continue;
        opening.attributes = opening.attributes.filter((a) => a !== attr);
        path.node.children = [attr.value];
        if (opening.selfClosing) {
          opening.selfClosing = false;
          path.node.closingElement = j.jsxClosingElement(opening.name);
        }
        changed = true;
      }
    }
  });

  return changed ? root.toSource(printOptions) : null;
}

module.exports = transform;
module.exports.parser = 'tsx';
module.exports.table = TABLE;
module.exports.covers = covers;
