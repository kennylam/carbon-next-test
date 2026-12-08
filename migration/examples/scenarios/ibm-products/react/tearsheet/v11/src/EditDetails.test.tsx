import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditDetails } from './EditDetails';

test('saves from the action bar', async () => {
  const onSave = vi.fn();
  render(<EditDetails open onClose={() => {}} onSave={onSave} />);
  expect(screen.getByText('Edit details')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalled();
});
