// jsdom lacks these; Carbon's preview inputs and floating menus use them.
if (!('setFormValue' in ElementInternals.prototype))
  Object.assign(ElementInternals.prototype, {
    setFormValue() {},
    setValidity() {},
  });

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
