import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProjectCard } from './ProjectCard';
import { ProjectPanel } from './ProjectPanel';

test('the card opens the project', async () => {
  const onOpen = vi.fn();
  render(<ProjectCard onOpen={onOpen} />);
  await userEvent.click(screen.getByRole('button', { name: 'Open' }));
  expect(onOpen).toHaveBeenCalled();
});

test('the side panel closes from its action', async () => {
  const onClose = vi.fn();
  render(<ProjectPanel open onClose={onClose} />);
  await userEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onClose).toHaveBeenCalled();
});
