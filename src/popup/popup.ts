import { POPUP_CONTENT } from './content';

/**
 * Populates the toolbar popup from the shared popup content.
 * Uses textContent and DOM creation only so no markup is injected.
 */
export function renderPopup(doc: Document): void {
  const elements: Array<[selector: string, text: string]> = [
    ['[data-popup-brand]', POPUP_CONTENT.brand],
    ['[data-popup-status]', POPUP_CONTENT.status],
    ['[data-popup-detail]', POPUP_CONTENT.detail],
    ['[data-popup-privacy]', POPUP_CONTENT.privacy],
  ];
  for (const [selector, text] of elements) {
    const element = doc.querySelector(selector);
    if (element) {
      element.textContent = text;
    }
  }

  const links = doc.querySelector('[data-popup-links]');
  if (!links) {
    return;
  }
  links.textContent = '';
  for (const link of POPUP_CONTENT.links) {
    const anchor = doc.createElement('a');
    anchor.href = link.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.textContent = link.label;
    links.appendChild(anchor);
  }
}

if (typeof document !== 'undefined') {
  renderPopup(document);
}
