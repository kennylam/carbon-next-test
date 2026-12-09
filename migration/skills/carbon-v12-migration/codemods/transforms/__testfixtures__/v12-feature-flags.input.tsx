import {
  Button,
  FeatureFlags,
  MenuItem,
  OverflowMenu,
  OverflowMenuItem,
  useFeatureFlag,
} from '@carbon/react';

export function Wrapped() {
  return (
    <FeatureFlags enableV12Overflowmenu>
      <OverflowMenu label="Options">
        <MenuItem label="Edit" />
      </OverflowMenu>
    </FeatureFlags>
  );
}

export function Mixed() {
  return (
    <FeatureFlags
      flags={{
        'enable-v12-overflowmenu': true,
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
      <FeatureFlags enableV12Release flags={{ 'enable-v12-autoalign': true }}>
        <Button>One</Button>
        <Button>Two</Button>
      </FeatureFlags>
      {false && <Button>Debug</Button>}
    </div>
  );
}

export function Gated({ onEdit }) {
  const enableV12OverflowMenu = useFeatureFlag('enable-v12-overflowmenu');
  const props = enableV12OverflowMenu
    ? { label: 'Actions' }
    : { 'aria-label': 'Actions', flipped: true };
  if (!enableV12OverflowMenu) {
    console.warn('v11 menu');
  }
  return (
    <OverflowMenu {...props}>
      {enableV12OverflowMenu
        ? [<MenuItem key="edit" label="Edit" onClick={onEdit} />]
        : [<OverflowMenuItem key="edit" itemText="Edit" hasDivider />]}
      {!enableV12OverflowMenu && <span>v11 only</span>}
    </OverflowMenu>
  );
}
