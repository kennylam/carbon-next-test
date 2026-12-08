import { TextInput } from '@carbon/react';
import { Tearsheet } from '@carbon/ibm-products';

interface EditDetailsProps {
  open: boolean;
  onClose: () => void;
  onSave: () => void;
}

/** The v11 monolithic, props-driven ibm-products Tearsheet. */
export function EditDetails({ open, onClose, onSave }: EditDetailsProps) {
  return (
    <Tearsheet
      open={open}
      label="Project settings"
      title="Edit details"
      description="Changes apply to every environment."
      hasCloseIcon
      onClose={() => {
        onClose();
        return true;
      }}
      actions={[
        { kind: 'secondary', label: 'Cancel', onClick: onClose },
        { kind: 'primary', label: 'Save', onClick: onSave },
      ]}>
      <div className="edit-details__body">
        <TextInput
          id="project-name"
          labelText="Project name"
          defaultValue="Alpha"
        />
      </div>
    </Tearsheet>
  );
}
