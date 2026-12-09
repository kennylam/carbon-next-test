import { Button, FeatureFlags, MenuItem, OverflowMenu } from '@carbon/react';

export function Wrapped() {
  return (
    <OverflowMenu label="Options">
      <MenuItem label="Edit" />
    </OverflowMenu>
  );
}

export function Mixed() {
  return (
    <FeatureFlags
      flags={{
        'enable-v12-dynamic-floating-styles': false,
        'enable-dialog-element': true,
      }}>
      <Button>Save</Button>
    </FeatureFlags>
  );
}

export function Nested() {
  return (
    <div>
      <Button>One</Button>
      <Button>Two</Button>
      {false && <Button>Debug</Button>}
    </div>
  );
}

export function Gated({ onEdit }) {
  const props = { label: 'Actions' };
  return (
    <OverflowMenu {...props}>
      {[<MenuItem key="edit" label="Edit" onClick={onEdit} />]}
    </OverflowMenu>
  );
}
