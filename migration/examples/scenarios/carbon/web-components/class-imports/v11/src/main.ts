import './index.scss';
// v11: importing a class file registers its element (and what it renders).
import '@carbon/web-components/es/components/button/button.js';
import CDSTextInput from '@carbon/web-components/es/components/text-input/text-input.js';
import { BUTTON_KIND } from '@carbon/web-components/es/components/button/defs.js';
import './status-badge';

export function render(root: HTMLElement) {
  root.innerHTML = `
    <cds-button kind="${BUTTON_KIND.PRIMARY}">Save</cds-button>
    <cds-text-input label="Name"></cds-text-input>
    <status-badge status="ready"></status-badge>
  `;
  const input = root.querySelector('cds-text-input');
  if (!(input instanceof CDSTextInput))
    throw new Error('cds-text-input is not registered');
  return input;
}

const root = document.getElementById('root');
if (root) render(root);
