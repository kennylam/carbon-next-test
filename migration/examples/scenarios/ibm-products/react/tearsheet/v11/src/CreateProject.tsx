import { TextInput } from '@carbon/react';
import { CreateTearsheet, CreateTearsheetStep } from '@carbon/ibm-products';

/** A create flow: a pattern in v12, not an exported component. */
export function CreateProject({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <CreateTearsheet
      open={open}
      title="Create project"
      submitButtonText="Create"
      cancelButtonText="Cancel"
      backButtonText="Back"
      nextButtonText="Next"
      onClose={onClose}
      onRequestSubmit={async () => onClose()}>
      <CreateTearsheetStep title="Basics" hasFieldset={false}>
        <TextInput id="new-project-name" labelText="Name" />
      </CreateTearsheetStep>
      <CreateTearsheetStep title="Review" hasFieldset={false}>
        <p>Review your project.</p>
      </CreateTearsheetStep>
    </CreateTearsheet>
  );
}
