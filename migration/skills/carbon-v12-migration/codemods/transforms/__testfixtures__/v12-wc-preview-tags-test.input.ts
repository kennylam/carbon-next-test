it('renders the email field', () => {
  const email = document.querySelector('cds-preview-text-input');
  expect(customElements.get("cds-preview-text-input")).toBeDefined();
  expect(email?.matches('cds-preview-text-input[label]')).toBe(true);
});
