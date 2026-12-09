import { LitElement, html } from 'lit';
import { property } from 'lit/decorators.js';
import { carbonElement as customElement } from '@carbon/web-components/es/globals/decorators/carbon-element.js';

/** An app element built the way v11's own components are. */
@customElement('status-badge')
export class StatusBadge extends LitElement {
  @property() status = 'idle';

  render() {
    return html`<span class="status">${this.status}</span>`;
  }
}
