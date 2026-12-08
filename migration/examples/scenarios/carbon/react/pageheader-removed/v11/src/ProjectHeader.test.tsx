import { render, screen } from '@testing-library/react';
import { ProjectHeader } from './ProjectHeader';

test('shows the title and breadcrumb', () => {
  render(<ProjectHeader />);
  expect(
    screen.getByRole('heading', { name: 'Project Alpha' })
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Projects' })).toBeInTheDocument();
});
