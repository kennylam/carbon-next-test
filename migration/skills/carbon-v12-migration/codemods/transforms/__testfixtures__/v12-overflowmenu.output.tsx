import { OverflowMenu, MenuItem, MenuItemDivider } from '@carbon/react';
import cx from 'classnames';

const actions = [
  { id: 'edit', label: 'Edit' },
  { id: 'share', label: 'Share' },
];

export function RowActions({ name, onDelete, onOpen, danger, up, canArchive }) {
  return (
    <OverflowMenu
      label="Row actions"
      menuAlignment="bottom-end"
      size="sm"
      tooltipAlignment="top-start"
      tooltipEnterDelayMs={100}
      menuOptionsClass="row-actions__menu"
      onOpen={onOpen}>
      <MenuItem label="Rename" data-testid="rename" id="rename" />
      <MenuItem
        label="Archive"
        className={[cx('archive', { danger }), "wrapper"].filter(Boolean).join(' ')} />
      {actions.map((a) => (
        <MenuItem key={a.id} label={a.label} />
      ))}
      {canArchive && <MenuItem label="Restore" />}
      {up && <MenuItemDivider />}
      <MenuItem label="Move" kind={danger ? 'danger' : undefined} />
      <MenuItemDivider />
      <MenuItem kind="danger" label="Delete" onClick={onDelete} />
    </OverflowMenu>
  );
}

export function Toolbar({ direction, flipped }) {
  return (
    <OverflowMenu
      label="More"
      menuAlignment={`${direction === 'top' ? 'top' : 'bottom'}-${flipped ? 'end' : 'start'}`}>
      <MenuItem label="One" />
    </OverflowMenu>
  );
}

export function Top() {
  return (
    <OverflowMenu label="Top" menuAlignment="top-start">
      <MenuItem label="One" />
    </OverflowMenu>
  );
}
