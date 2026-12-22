import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PasteSessionCoordinator } from '../../src/adapter/coordinator';
import { getSupportedGitHubPage, isSupportedGitHubEditor } from '../../src/adapter/editor';

function loadCompareFixture(): Document {
  const html = readFileSync(new URL('./fixtures/compare-pull-request.html', import.meta.url), 'utf8');
  return parseHTML(html).document;
}

const sameRepoComparePath = '/necoz-oss/safe-paste/compare/feat/61-pem-private-key-detection...main';
const forkComparePath = '/johnnylemonny/safe-paste/compare/feat/issue-20-openai-aws-rules...necoz-oss:safe-paste:main';

describe('Compare pull request creation editor allowlist', () => {
  it.each([
    '/org/repo/compare/main...feature',
    sameRepoComparePath,
    forkComparePath,
    '/johnnylemonny/safe-paste/compare/feat/issue-20-openai-aws-rules...main',
  ])('recognizes compare creation pathname %s', (pathname) => {
    expect(getSupportedGitHubPage(pathname)).toBe('compare-pull-request');
    expect(getSupportedGitHubPage(`${pathname}/`)).toBe('compare-pull-request');
  });

  it.each([
    '/org/repo/compare',
    '/org/repo/compare/',
    '/org/repo/compare/...',
    '/org/repo/compare/main...',
    '/org/repo/compare/...feature',
    '/org/repo/compare/main..feature',
    '/org/repo/compare/a...b...c',
    '/org/repo/compare//main...feature',
    '/org/repo/compare/main...feature//',
    '/orgs/necoz-oss/compare/main...feature',
  ])('rejects non-creation or malformed compare pathname %s', (pathname) => {
    const doc = loadCompareFixture();
    expect(getSupportedGitHubPage(pathname)).toBeNull();
    expect(isSupportedGitHubEditor(doc.querySelector('input[name="pull_request[title]"]'), pathname)).toBe(false);
    expect(isSupportedGitHubEditor(doc.getElementById('pull_request_body'), pathname)).toBe(false);
  });

  it('recognizes only the PR creation title and body inside form#new_pull_request.new-pr-form', () => {
    const doc = loadCompareFixture();
    const accepted = Array.from(doc.querySelectorAll('input, textarea, [contenteditable]'))
      .filter((el) => isSupportedGitHubEditor(el, sameRepoComparePath));

    expect(accepted).toEqual([
      doc.querySelector('form#new_pull_request input[name="pull_request[title]"]'),
      doc.querySelector('form#new_pull_request textarea#pull_request_body'),
    ]);
  });

  it('tolerates alternate React-generated IDs and wrappers on the title input', () => {
    const doc = loadCompareFixture();
    const title = doc.querySelector<HTMLInputElement>('form#new_pull_request input[name="pull_request[title]"]')!;
    title.id = '_R_99_alt_';
    title.className = 'prc-components-Input-OtherHash';
    const extraWrapper = doc.createElement('div');
    title.parentElement!.append(extraWrapper);
    extraWrapper.append(title);

    expect(isSupportedGitHubEditor(title, forkComparePath)).toBe(true);
  });

  it('rejects compare editors when form#new_pull_request or .new-pr-form is missing', () => {
    const doc = loadCompareFixture();
    const form = doc.getElementById('new_pull_request')!;
    const title = doc.querySelector<HTMLInputElement>('input[name="pull_request[title]"]')!;
    const body = doc.getElementById('pull_request_body')!;

    form.classList.remove('new-pr-form');
    expect(isSupportedGitHubEditor(title, sameRepoComparePath)).toBe(false);
    expect(isSupportedGitHubEditor(body, sameRepoComparePath)).toBe(false);

    form.classList.add('new-pr-form');
    form.id = 'other_form';
    expect(isSupportedGitHubEditor(title, sameRepoComparePath)).toBe(false);
    expect(isSupportedGitHubEditor(body, sameRepoComparePath)).toBe(false);
  });

  it('does not match compare editors on unsupported routes or non-text input types', () => {
    const doc = loadCompareFixture();
    const title = doc.querySelector<HTMLInputElement>('input[name="pull_request[title]"]')!;
    const body = doc.getElementById('pull_request_body')!;

    for (const pathname of [
      '/org/repo/discussions/new',
      '/org/repo/discussions/42',
      '/org/repo/releases/new',
      '/org/repo/settings',
      '/org/repo/commit/abc123',
    ]) {
      expect(isSupportedGitHubEditor(title, pathname), pathname).toBe(false);
      expect(isSupportedGitHubEditor(body, pathname), pathname).toBe(false);
    }

    title.type = 'search';
    expect(isSupportedGitHubEditor(title, sameRepoComparePath)).toBe(false);
  });
});

describe('Paste and redaction on compare PR creation editors', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    { selector: 'form#new_pull_request input[name="pull_request[title]"]', separator: '' },
    { selector: 'form#new_pull_request textarea#pull_request_body', separator: '\n' },
  ] as const)('handles native paste, warning, Dismiss, stale refusal, and Redact for $selector', ({
    selector,
    separator,
  }) => {
    vi.useFakeTimers();
    const doc = loadCompareFixture();
    const editor = doc.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    vi.stubGlobal('window', { location: { pathname: sameRepoComparePath } });
    vi.stubGlobal('Event', doc.defaultView!.Event);
    const onFindings = vi.fn();
    const coordinator = new PasteSessionCoordinator({ onFindings });
    const secret = `ghp_${'a'.repeat(36)}`;
    const readClipboard = vi.fn(() => `line \n${secret}`);
    const preventDefault = vi.fn();
    const paste = {
      target: editor,
      isTrusted: true,
      clipboardData: { getData: readClipboard },
      preventDefault,
    };

    try {
      editor.value = 'before OLD after';
      editor.selectionStart = 7;
      editor.selectionEnd = 10;

      // Untrusted paste is ignored without reading clipboard data.
      coordinator.handlePasteEvent({ ...paste, isTrusted: false } as unknown as ClipboardEvent);
      expect(readClipboard).not.toHaveBeenCalled();

      // Insertion mismatch rejects warning safely without blocking native paste.
      coordinator.handlePasteEvent(paste as unknown as ClipboardEvent);
      expect(preventDefault).not.toHaveBeenCalled();
      editor.value = `before line ${separator}${secret} changed after`;
      vi.advanceTimersByTime(0);
      expect(onFindings).not.toHaveBeenCalled();

      // Matching paste surfaces masked warning and Dismiss leaves editor unchanged.
      editor.value = 'before OLD after';
      coordinator.handlePasteEvent(paste as unknown as ClipboardEvent);
      editor.value = `before line ${separator}${secret} after`;
      vi.advanceTimersByTime(0);
      expect(onFindings).toHaveBeenCalledOnce();
      expect(onFindings.mock.calls[0]?.[0].findings[0].mask).toBe('ghp_••••••••');
      const dismissed = coordinator.getActiveSession(editor)!;
      coordinator.dismissSession(dismissed);
      expect(coordinator.executeRedaction(dismissed).success).toBe(false);
      expect(editor.value).toBe(`before line ${separator}${secret} after`);

      // Editing after warning invalidates Redact (stale-session protection).
      editor.value = 'before OLD after';
      coordinator.handlePasteEvent(paste as unknown as ClipboardEvent);
      editor.value = `before line ${separator}${secret} after`;
      vi.advanceTimersByTime(0);
      const staleSession = coordinator.getActiveSession(editor)!;
      editor.value += ' edited';
      expect(coordinator.executeRedaction(staleSession)).toMatchObject({ success: false, reason: 'stale' });
      expect(editor.value).toBe(`before line ${separator}${secret} after edited`);

      // Explicit Redact replaces only the token and dispatches bubbling input event.
      editor.value = 'before OLD after';
      coordinator.handlePasteEvent(paste as unknown as ClipboardEvent);
      editor.value = `before line ${separator}${secret} after`;
      vi.advanceTimersByTime(0);
      const inputListener = vi.fn();
      editor.addEventListener('input', inputListener);
      expect(coordinator.executeRedaction(editor).success).toBe(true);
      expect(editor.value).toBe(`before line ${separator}[REDACTED_GITHUB_PAT] after`);
      expect(inputListener).toHaveBeenCalledOnce();
      expect(coordinator.executeRedaction(editor).success).toBe(false);
    } finally {
      coordinator.disposeAll();
    }
  });
});
