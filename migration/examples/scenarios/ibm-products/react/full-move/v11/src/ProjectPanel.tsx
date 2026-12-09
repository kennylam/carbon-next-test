import { TextInput } from '@carbon/react';
import { SidePanel, UserProfileImage } from '@carbon/ibm-products';

/** SidePanel moved to @carbon/react unchanged; UserProfileImage is UserAvatar. */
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
      <UserProfileImage
        initials="Ada Lovelace"
        kind="user"
        size="lg"
        theme="light"
        tooltipText="Owner"
      />
      <TextInput id="panel-owner" labelText="Owner" defaultValue="Ada" />
    </SidePanel>
  );
}
