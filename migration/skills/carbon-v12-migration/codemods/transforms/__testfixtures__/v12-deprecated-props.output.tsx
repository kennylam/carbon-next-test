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
      <AILabel textLabel="Text" ariaLabel="Label" align="bottom-start" />
      <AccordionItem title="One" renderToggle={(p) => <button {...p} />} />
      <ActionableNotification title="t" />
      <ActionableNotification title="t" hasFocus={false} />
      <ActionableNotification title="t" aria-label="Close" />
      <Callout kind="warning" title="e" />
      <Callout kind={kind} title="dynamic, unchanged" />
      <DataTable rows={rows} headers={headers}>{(props) => <div {...props} />}</DataTable>
      <DefinitionTooltip definition="A definition">Term</DefinitionTooltip>
      <Dropdown id="d" label="l" titleText="t" items={[]} aria-label="Status" />
      <HeaderMenuItem as={Link} to="/" isActive>
        Home
      </HeaderMenuItem>
      <Loading />
      <Search labelText="s" />
      <Search labelText="s" role="combobox" />
      <SearchSkeleton size="sm" />
      <SelectableTile id="t">
        A
      </SelectableTile>
      <StructuredListWrapper aria-label="List" />
      <Toggletip align="right-start" />
      <Toggletip align={align} />
      <TreeNode id="n" label="n" />
    </>
  );
}
