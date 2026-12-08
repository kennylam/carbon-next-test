import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PlanPicker } from './PlanPicker';
import { RegionList } from './RegionList';

test('selecting a plan reports its id', async () => {
  const onSelect = vi.fn();
  render(<PlanPicker onSelect={onSelect} />);
  await userEvent.click(screen.getByText('Standard'));
  expect(onSelect).toHaveBeenCalledWith('standard');
});

test('selected plan markup matches the snapshot', async () => {
  const { container } = render(<PlanPicker onSelect={() => {}} />);
  await userEvent.click(screen.getByText('Lite'));
  expect(container.firstChild).toMatchSnapshot();
});

test('region checkmark is in the last cell of each row', () => {
  render(<RegionList />);
  const rows = screen.getAllByRole('row').slice(1);
  for (const row of rows) {
    const cells = row.querySelectorAll('.cds--structured-list-td');
    expect(cells[cells.length - 1].querySelector('svg')).not.toBeNull();
  }
});
