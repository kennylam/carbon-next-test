/**
 * Moves imports of components that migrated from @carbon/ibm-products to
 * @carbon/react (ADR 0009), renaming preview/previewCandidate exports to their
 * core names:
 *
 *   import { SidePanel, preview__Tearsheet as Tearsheet } from '@carbon/ibm-products';
 *   ->
 *   import { SidePanel, Tearsheet } from '@carbon/react';
 *
 * Specifiers it doesn't know stay in the @carbon/ibm-products import. Type
 * imports go to an `import type` from @carbon/react. Props are unchanged for
 * every name in MOVES (checked against @carbon/react 2.0.0-beta.0 types).
 *
 * Runs after the transforms that rewrite monolithic ibm-products components
 * (ibm-products-update-tearsheet, -userprofileimage, -http-errors), whose
 * output still imports from @carbon/ibm-products.
 *
 * Options:
 *   --dropEntries=true  also remove side-effect imports of
 *                       @carbon/ibm-products/* (CSS), for when nothing
 *                       imports from the package after the migration.
 */

'use strict';

const { printOptionsFor } = require('./v12-utils');

const FROM = '@carbon/ibm-products';
const TO = '@carbon/react';

/** ibm-products export -> @carbon/react export. */
const MOVES = {
  SidePanel: 'SidePanel',
  SidePanelProps: 'SidePanelProps',
  UserAvatar: 'UserAvatar',
  EditInPlace: 'EditInPlace',
  FullPageError: 'FullPageError',
  FullPageErrorProps: 'FullPageErrorProps',
  InterstitialScreen: 'InterstitialScreen',
  InterstitialScreenView: 'InterstitialScreenView',
  InterstitialScreenProps: 'InterstitialScreenProps',
  InterstitialScreenComponent: 'InterstitialScreenComponent',
  InterstitialScreenBodyProps: 'InterstitialScreenBodyProps',
  InterstitialScreenFooterProps: 'InterstitialScreenFooterProps',
  InterstitialScreenHeaderProps: 'InterstitialScreenHeaderProps',
  ActionType: 'ActionType',
  NotificationsPanel: 'NotificationsPanel',
  NotificationsPanelProps: 'NotificationsPanelProps',
  OptionsTile: 'OptionsTile',
  OptionsTileProps: 'OptionsTileProps',
  ScrollGradient: 'ScrollGradient',
  preview__TruncatedText: 'TruncatedText',
  TruncatedTextProps: 'TruncatedTextProps',
  preview__AddSelect: 'AddSelect',
  preview__AddSelectProps: 'AddSelectProps',
  AddSelectData: 'AddSelectData',
  AddSelectItem: 'AddSelectItem',
  ItemDetailEntry: 'ItemDetailEntry',
  ItemDetails: 'ItemDetails',
  ItemStatus: 'ItemStatus',
  SearchOptions: 'SearchOptions',
  preview__Coachmark: 'Coachmark',
  preview__CoachmarkBeacon: 'CoachmarkBeacon',
  preview__CoachmarkTagline: 'CoachmarkTagline',
  CoachmarkComponent: 'CoachmarkComponent',
  CoachmarkContentProps: 'CoachmarkContentProps',
  CoachmarkTaglineProps: 'CoachmarkTaglineProps',
  previewCandidate__CoachmarkBeacon: 'CoachmarkBeacon',
  preview__PageHeader: 'PageHeader',
  preview__Tearsheet: 'Tearsheet',
  preview__TearsheetProps: 'TearsheetProps',
  StackProvider: 'StackProvider',
  StackContextType: 'StackContextType',
  TearsheetComponentType: 'TearsheetComponentType',
  TearsheetFooterProps: 'TearsheetFooterProps',
  MainContentProps: 'MainContentProps',
  SummaryContentProps: 'SummaryContentProps',
  TearsheetBodyProps: 'TearsheetBodyProps',
  InfluencerProps: 'InfluencerProps',
  TearsheetHeaderProps: 'TearsheetHeaderProps',
  TearsheetNavigationBarProps: 'TearsheetNavigationBarProps',
  TearsheetScrollButtonProps: 'TearsheetScrollButtonProps',
  TearsheetHeaderActionItemProps: 'TearsheetHeaderActionItemProps',
  TearsheetHeaderActionsProps: 'TearsheetHeaderActionsProps',
  TearsheetHeaderContentProps: 'TearsheetHeaderContentProps',
  previewCandidate__ConditionBuilder: 'ConditionBuilder',
  ConditionBuilderContext: 'ConditionBuilderContext',
  getEmptyState: 'getEmptyState',
  previewCandidate__BigNumber: 'preview__BigNumber',
  previewCandidate__BigNumberSkeleton: 'preview__BigNumberSkeleton',
  BigNumberProps: 'preview__BigNumberProps',
  previewCandidate__Guidebanner: 'preview__Guidebanner',
  previewCandidate__GuidebannerElement: 'preview__GuidebannerElement',
  previewCandidate__GuidebannerElementButton:
    'preview__GuidebannerElementButton',
  previewCandidate__GuidebannerElementLink: 'preview__GuidebannerElementLink',
  GuidebannerProps: 'GuidebannerProps',
  GuidebannerElementProps: 'GuidebannerElementProps',
  GuidebannerElementButtonProps: 'GuidebannerElementButtonProps',
  GuidebannerElementLinkProps: 'GuidebannerElementLinkProps',
};

function transform(fileInfo, api, options = {}) {
  const j = api.jscodeshift;
  const root = j(fileInfo.source);
  const dropEntries = String(options.dropEntries) === 'true';
  const moved = { value: [], type: [] };
  const emptied = new Set(); // declarations left with nothing to import
  let anchor = null; // first declaration touched: new imports go there

  root.find(j.ImportDeclaration).forEach((p) => {
    const source = p.node.source.value;
    if (
      dropEntries &&
      source.startsWith(`${FROM}/`) &&
      !p.node.specifiers?.length
    ) {
      anchor ??= p.node;
      emptied.add(p.node);
      return;
    }
    if (source !== FROM) return;
    const declType = p.node.importKind === 'type';
    const specifiers = p.node.specifiers ?? [];
    const keep = [];
    for (const s of specifiers) {
      const to = s.type === 'ImportSpecifier' ? MOVES[s.imported.name] : null;
      if (!to) keep.push(s);
      else
        moved[declType || s.importKind === 'type' ? 'type' : 'value'].push({
          imported: to,
          local: s.local.name,
        });
    }
    if (keep.length === specifiers.length) return;
    anchor ??= p.node;
    if (keep.length) p.node.specifiers = keep;
    else emptied.add(p.node);
  });
  if (!anchor) return null;

  const specifier = ({ imported, local }) =>
    j.importSpecifier(
      j.identifier(imported),
      local !== imported ? j.identifier(local) : null
    );
  const has = (decl, { imported, local }) =>
    decl.specifiers.some(
      (s) =>
        s.type === 'ImportSpecifier' &&
        s.imported.name === imported &&
        s.local.name === local
    );

  const newDecls = [];
  for (const kind of ['value', 'type']) {
    if (!moved[kind].length) continue;
    const existing = root
      .find(j.ImportDeclaration, { source: { value: TO } })
      .filter(
        (p) =>
          (p.node.importKind === 'type') === (kind === 'type') &&
          p.node.specifiers.every((s) => s.type === 'ImportSpecifier')
      )
      .paths()[0];
    if (existing) {
      for (const m of moved[kind])
        if (!has(existing.node, m)) existing.node.specifiers.push(specifier(m));
    } else {
      const decl = j.importDeclaration(
        moved[kind].map(specifier),
        j.literal(TO)
      );
      if (kind === 'type') decl.importKind = 'type';
      newDecls.push(decl);
    }
  }

  const body = root.get().node.program.body;
  const at = body.indexOf(anchor);
  if (emptied.has(anchor) && newDecls.length)
    newDecls[0].comments = anchor.comments; // keep a leading comment
  body.splice(at + 1, 0, ...newDecls);
  root.get().node.program.body = body.filter((n) => !emptied.has(n));

  return root.toSource(
    options.printOptions || printOptionsFor(fileInfo.source)
  );
}

module.exports = transform;
module.exports.MOVES = MOVES;
module.exports.parser = 'tsx';
