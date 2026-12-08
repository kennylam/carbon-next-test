import { OverflowMenu, OverflowMenuItem } from '@carbon/react';
import cx from 'classnames';

const actions = [
  { id: 'edit', label: 'Edit' },
  { id: 'share', label: 'Share' },
];

export function RowActions({ name, onDelete, onOpen, danger, up, canArchive }) {
  return (
    <OverflowMenu
      aria-label={`Actions for ${name}`}
      iconDescription="Row actions"
      flipped
      size="sm"
      align="top-left"
      enterDelayMs={100}
      menuOptionsClass="row-actions__menu"
      onOpen={onOpen}>
      <OverflowMenuItem itemText="Rename" data-testid="rename" id="rename" requireTitle />
      <OverflowMenuItem
        itemText="Archive"
        className={cx('archive', { danger })}
        wrapperClassName="wrapper"
      />
      {actions.map((a) => (
        <OverflowMenuItem key={a.id} itemText={a.label} />
      ))}
      {canArchive && <OverflowMenuItem itemText="Restore" />}
      <OverflowMenuItem itemText="Move" hasDivider={up} isDelete={danger} />
      <OverflowMenuItem
        hasDivider
        isDelete
        itemText="Delete"
        onClick={onDelete}
      />
    </OverflowMenu>
  );
}

export function Toolbar({ direction, flipped }) {
  return (
    <OverflowMenu label="More" iconDescription="ignored" direction={direction} flipped={flipped}>
      <OverflowMenuItem itemText="One" />
    </OverflowMenu>
  );
}

export function Top() {
  return (
    <OverflowMenu ariaLabel="Top" direction="top">
      <OverflowMenuItem itemText="One" />
    </OverflowMenu>
  );
}
