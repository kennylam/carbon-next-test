import { Download, Filter } from '@carbon/icons-react';
import { Button, Tag, TextInput } from '@carbon/react';
import './overrides.scss';

/** No tests: overrides are only caught by eye or by visual regression. */
export function Toolbar() {
  return (
    <div className="app-toolbar">
      <TextInput
        id="toolbar-search"
        labelText="Search"
        hideLabel
        placeholder="Search"
      />
      <Button kind="secondary" renderIcon={Filter}>
        Filter
      </Button>
      <Button renderIcon={Download}>Export</Button>
      <Tag type="blue">Beta</Tag>
    </div>
  );
}
