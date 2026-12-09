it('renders the email field', () => {
  const email = document.querySelector('cds-text-input');
  expect(customElements.get("cds-text-input")).toBeDefined();
  expect(email?.matches('cds-text-input[label]')).toBe(true);
});
