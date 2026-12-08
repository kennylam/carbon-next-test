import { OverflowMenu, OverflowMenuItem } from '@carbon/react';

// Items the transform can't convert stay as they are (and their import too).
export function Menu({ items }) {
  return (
    <OverflowMenu aria-label="Menu">
      <OverflowMenuItem itemText={<strong>Bold</strong>} />
      {items.map((item) => (
        <OverflowMenuItem key={item.id} itemText={item.label} hasDivider />
      ))}
    </OverflowMenu>
  );
}
