import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';

test('expands an accordion item', async () => {
  render(<App />);
  const trigger = screen.getByRole('button', {
    name: 'How do I reset my password?',
  });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
});
