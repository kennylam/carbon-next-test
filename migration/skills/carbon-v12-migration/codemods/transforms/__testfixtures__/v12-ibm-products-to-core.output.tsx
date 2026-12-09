// Product panels
import { TagSet } from '@carbon/ibm-products';
import type { SidePanelProps } from '@carbon/react';
import { Button, SidePanel, Tearsheet, ConditionBuilder, UserAvatar } from '@carbon/react';

export function Panel(props: SidePanelProps) {
  return (
    <SidePanel {...props}>
      <Tearsheet open />
      <TagSet tags={[]} />
      <ConditionBuilder />
      <UserAvatar />
      <Button>Go</Button>
    </SidePanel>
  );
}
