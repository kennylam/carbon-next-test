import { OverflowMenu, OverflowMenuItem } from '@carbon/react';

interface RowActionsProps {
  name: string;
  onEdit: () => void;
  onDelete: () => void;
  /** Analytics hook: fires when the menu opens. */
  onMenuOpen: () => void;
}

export function RowActions({
  name,
  onEdit,
  onDelete,
  onMenuOpen,
}: RowActionsProps) {
  return (
    <OverflowMenu
      aria-label={`Actions for ${name}`}
      iconDescription={`Actions for ${name}`}
      flipped
      size="sm"
      menuOptionsClass="row-actions__menu"
      onOpen={onMenuOpen}>
      <OverflowMenuItem itemText="Edit" onClick={onEdit} />
      <OverflowMenuItem itemText="Duplicate" disabled />
      <OverflowMenuItem
        hasDivider
        isDelete
        itemText="Delete"
        onClick={onDelete}
      />
    </OverflowMenu>
  );
}
