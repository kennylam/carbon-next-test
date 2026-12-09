import html from '../index.html?raw';
import './main';

beforeEach(() => {
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    'text/html'
  ).body.innerHTML;
});

it('upgrades the Carbon elements on the page', () => {
  for (const selector of [
    'cds-page-header',
    'cds-overflow-menu',
    '[name="email"]',
    'cds-toggle',
  ]) {
    const el = document.querySelector(selector);
    expect(el, selector).not.toBeNull();
    expect(el!.constructor, selector).not.toBe(HTMLElement);
  }
});

it('renders the email field as the preview text input', () => {
  const email = document.querySelector('cds-preview-text-input');
  expect(email?.getAttribute('label')).toBe('Email');
});
