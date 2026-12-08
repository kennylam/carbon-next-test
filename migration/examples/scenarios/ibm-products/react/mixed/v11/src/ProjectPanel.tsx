import { TextInput } from '@carbon/react';
import { SidePanel } from '@carbon/ibm-products';

/** SidePanel moved to @carbon/react unchanged in v12. */
export function ProjectPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <SidePanel
      open={open}
      onRequestClose={onClose}
      title="Project details"
      subtitle="Alpha"
      size="md"
      includeOverlay
      actions={[{ kind: 'primary', label: 'Done', onClick: onClose }]}>
      <TextInput id="panel-owner" labelText="Owner" defaultValue="Ada" />
    </SidePanel>
  );
}
