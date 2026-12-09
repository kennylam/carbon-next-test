import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';

test('the side panel closes from its action', async () => {
  render(<App />);
  await userEvent.click(screen.getByRole('button', { name: 'Details' }));
  await userEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByRole('button', { name: 'Details' })).toBeInTheDocument();
});

test('a missing project links back to the list', () => {
  render(<App missing />);
  expect(screen.getByText('Page not found')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'All projects' })).toHaveAttribute(
    'href',
    '/projects'
  );
});
