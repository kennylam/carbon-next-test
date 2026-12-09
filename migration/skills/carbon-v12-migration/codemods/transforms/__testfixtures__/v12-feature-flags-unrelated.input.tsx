import { Button, FeatureFlags, useFeatureFlag } from '@carbon/react';

export function Other() {
  const grid = useFeatureFlag('enable-css-grid');
  return (
    <FeatureFlags flags={{ 'enable-dialog-element': true }}>
      {grid ? <Button>Grid</Button> : null}
      {false && <Button>Debug</Button>}
    </FeatureFlags>
  );
}
