import { Add } from '@carbon/icons-react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MyButton } from './MyButton';

test('maps tones to Carbon button kinds', () => {
  render(
    <>
      <MyButton onClick={() => {}}>Save</MyButton>
      <MyButton tone="danger" onClick={() => {}}>
        Delete
      </MyButton>
      <MyButton tone="quiet" onClick={() => {}}>
        Cancel
      </MyButton>
    </>
  );
  expect(screen.getByRole('button', { name: 'Save' })).toHaveClass(
    'cds--btn--primary'
  );
  expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass(
    'cds--btn--danger'
  );
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveClass(
    'cds--btn--ghost'
  );
});

test('calls onClick', async () => {
  const onClick = vi.fn();
  render(<MyButton onClick={onClick}>Save</MyButton>);
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onClick).toHaveBeenCalledOnce();
});

test('matches the DOM snapshot with an icon', () => {
  const { container } = render(
    <MyButton icon={Add} onClick={() => {}}>
      Create project
    </MyButton>
  );
  expect(container.firstChild).toMatchSnapshot();
});
