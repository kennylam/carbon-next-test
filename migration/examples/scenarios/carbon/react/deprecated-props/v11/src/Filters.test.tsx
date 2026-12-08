import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Filters } from './Filters';

test('renders every filter with its label', () => {
  render(<Filters onChange={() => {}} />);
  expect(screen.getByRole('combobox', { name: 'Region' })).toBeInTheDocument();
  expect(screen.getByLabelText('Owner')).toBeInTheDocument();
  expect(screen.getByRole('searchbox')).toBeInTheDocument();
});

test('reports text input changes', async () => {
  const onChange = vi.fn();
  render(<Filters onChange={onChange} />);
  await userEvent.type(screen.getByLabelText('Owner'), 'ada');
  expect(onChange).toHaveBeenLastCalledWith('owner', 'ada');
});
