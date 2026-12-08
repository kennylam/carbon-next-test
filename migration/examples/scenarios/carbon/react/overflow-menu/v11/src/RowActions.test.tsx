import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RowActions } from './RowActions';

function setup() {
  const props = {
    name: 'Project Alpha',
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onMenuOpen: vi.fn(),
  };
  render(<RowActions {...props} />);
  return props;
}

test('opens the menu and runs an action', async () => {
  const props = setup();
  await userEvent.click(
    screen.getByRole('button', { name: 'Actions for Project Alpha' })
  );
  expect(props.onMenuOpen).toHaveBeenCalled();
  await userEvent.click(screen.getByText('Edit'));
  expect(props.onEdit).toHaveBeenCalled();
});

test('marks the delete action as dangerous', async () => {
  setup();
  await userEvent.click(
    screen.getByRole('button', { name: 'Actions for Project Alpha' })
  );
  // Relies on the v11 OverflowMenuItem markup.
  const danger = document.querySelector(
    '.cds--overflow-menu-options__option--danger'
  );
  expect(danger).toHaveTextContent('Delete');
});
