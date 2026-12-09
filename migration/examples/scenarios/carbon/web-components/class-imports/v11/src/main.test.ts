import { render } from './main';

it('registers every element the app renders', () => {
  for (const tag of ['cds-button', 'cds-text-input', 'status-badge'])
    expect(customElements.get(tag), tag).toBeDefined();
});

it('renders the text input as a Carbon element', () => {
  const input = render(document.createElement('div'));
  expect(input.label).toBe('Name');
});
