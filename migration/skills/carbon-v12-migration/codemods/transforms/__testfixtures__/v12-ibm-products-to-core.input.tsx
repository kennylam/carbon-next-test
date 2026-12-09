// Product panels
import {
  SidePanel,
  preview__Tearsheet as Tearsheet,
  TagSet,
  previewCandidate__ConditionBuilder as ConditionBuilder,
} from '@carbon/ibm-products';
import { UserAvatar } from '@carbon/ibm-products';
import type { SidePanelProps } from '@carbon/ibm-products';
import { Button } from '@carbon/react';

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
