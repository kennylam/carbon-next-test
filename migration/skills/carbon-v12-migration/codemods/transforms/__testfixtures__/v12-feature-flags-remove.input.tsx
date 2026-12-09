import { Button, FeatureFlags } from '@carbon/react';

export function OptOut() {
  return (
    <FeatureFlags
      flags={{
        'enable-v12-overflowmenu': true,
        'enable-v12-dynamic-floating-styles': false,
      }}>
      <Button>Save</Button>
    </FeatureFlags>
  );
}
