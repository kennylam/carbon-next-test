import {
  AILabel,
  AccordionItem,
  ActionableNotification,
  Callout,
  DataTable,
  DefinitionTooltip,
  Dropdown,
  HeaderMenuItem,
  Loading,
  Search,
  SearchSkeleton,
  SelectableTile,
  StructuredListWrapper,
  Toggletip,
  TreeNode,
} from '@carbon/react';
import { Link } from 'react-router-dom';

export function Page({ align, rows, headers, kind }) {
  return (
    <>
      <AILabel aiTextLabel="Text" slugLabel="Label" align="bottom-left" caret />
      <AccordionItem title="One" renderExpando={(p) => <button {...p} />} />
      <ActionableNotification title="t" hasFocus />
      <ActionableNotification title="t" hasFocus={false} />
      <ActionableNotification title="t" ariaLabel="Close" aria-label="Ignored" />
      <Callout kind="error" title="e" />
      <Callout kind={kind} title="dynamic, unchanged" />
      <DataTable rows={rows} headers={headers} render={(props) => <div {...props} />} />
      <DefinitionTooltip tooltipText="A definition">Term</DefinitionTooltip>
      <Dropdown id="d" label="l" titleText="t" items={[]} ariaLabel="Status" />
      <HeaderMenuItem element={Link} to="/" isCurrentPage>
        Home
      </HeaderMenuItem>
      <Loading id="spinner" />
      <Search labelText="s" role="searchbox" />
      <Search labelText="s" role="combobox" />
      <SearchSkeleton small />
      <SelectableTile id="t" name="tiles" value="a">
        A
      </SelectableTile>
      <StructuredListWrapper ariaLabel="List" />
      <Toggletip align="right-top" caret={false} />
      <Toggletip align={align} />
      <TreeNode id="n" label="n" depth={2} selected={['n']} active="n" />
    </>
  );
}
