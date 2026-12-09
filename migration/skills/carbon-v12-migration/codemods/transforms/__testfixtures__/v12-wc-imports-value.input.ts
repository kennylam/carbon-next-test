import CDSPreviewTextInput from '@carbon/web-components/es/components/text-input/next/text-input.js';
import '@carbon/web-components/es/components/text-input/index.js';

export const isInput = (el: Element) => el instanceof CDSPreviewTextInput;
