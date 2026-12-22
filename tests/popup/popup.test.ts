import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { POPUP_CONTENT } from '../../src/popup/content';
import { renderPopup } from '../../src/popup/popup';

function renderPopupDocument(): Document {
  const html = fs.readFileSync(
    path.resolve(__dirname, '../../src/popup/popup.html'),
    'utf-8'
  );
  const { document } = parseHTML(html);
  const doc = document as unknown as Document;
  renderPopup(doc);
  return doc;
}

describe('SafePaste toolbar popup', () => {
  it('shows the local protection status and privacy guarantees', () => {
    const doc = renderPopupDocument();

    expect(doc.querySelector('[data-popup-brand]')?.textContent).toBe('SafePaste');
    expect(doc.querySelector('[data-popup-status]')?.textContent).toBe(
      'SafePaste is active on GitHub'
    );
    expect(doc.querySelector('[data-popup-detail]')?.textContent).toBe(
      POPUP_CONTENT.detail
    );
    expect(doc.querySelector('[data-popup-privacy]')?.textContent).toBe(
      'Local-first • Zero network access • Zero secret retention'
    );
  });

  it('links to the repository and privacy documentation without duplicating links', () => {
    const doc = renderPopupDocument();
    renderPopup(doc);

    const links = Array.from(doc.querySelectorAll('a'));
    expect(links).toHaveLength(2);
    expect(
      links.map((link) => [link.textContent, link.getAttribute('href')])
    ).toEqual([
      [
        'GitHub repository',
        'https://github.com/necoz-oss/safe-paste',
      ],
      [
        'Privacy and safety docs',
        'https://github.com/necoz-oss/safe-paste/blob/main/docs/privacy-and-safety.md',
      ],
    ]);
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
  });

  it('marks the decorative shield icon as hidden from assistive technology', () => {
    const doc = renderPopupDocument();

    expect(doc.querySelector('.badge')?.getAttribute('aria-hidden')).toBe(
      'true'
    );
  });
});
