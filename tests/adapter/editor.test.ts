import { describe, expect, it } from 'vitest';
import {
  isSupportedGitHubEditor,
  isGitHubIssuePage,
  extractPastedPlaintext,
  isTrustedEvent,
  SUPPORTED_GITHUB_EDITOR_SELECTORS,
  MODERN_GITHUB_EDITOR_CONTAINER_SELECTORS,
} from '../../src/adapter/editor';

describe('Adapter: Editor Recognition & Event Helpers', () => {
  const supportedPaths = ['/org/repo/issues/new', '/org/repo/issues/42', '/org/repo/pull/42', '/org/repo/pull/42/files'];
  const unsupportedPaths = ['', '/', 'blank', 'about:blank', '/settings/profile', '/org/repo/settings', '/org/repo', '/org/repo/discussions/42', '/org/repo/releases/new', '/org/repo/commit/abc123', '/org/repo/commits/main', '/org/repo/issues-archive', '/issues/123'];

  describe('isGitHubIssuePage', () => {
    it('accepts issue and pull request paths and rejects unrelated or unconfigured paths', () => {
      for (const path of [...supportedPaths, '/org/repo/issues', '/org/repo/issues/42?tab=comments']) {
        expect(isGitHubIssuePage(path), path).toBe(true);
      }
      for (const path of unsupportedPaths) {
        expect(isGitHubIssuePage(path), path).toBe(false);
      }
      expect(isGitHubIssuePage()).toBe(false);
    });
  });

  describe('isSupportedGitHubEditor', () => {
    const fallbackEditors = [
      { id: 'issue_body' },
      { name: 'issue[body]' },
      { id: 'new_comment_field' },
      { name: 'comment[body]' },
      { className: 'form-control js-comment-field js-paste-markdown' },
    ].map((attributes) => ({ tagName: 'TEXTAREA', ...attributes }));

    const classicEditors = SUPPORTED_GITHUB_EDITOR_SELECTORS.map((matched) => ({
      tagName: 'TEXTAREA',
      matches: (selector: string) => selector === matched,
    }));
    const modernEditors = MODERN_GITHUB_EDITOR_CONTAINER_SELECTORS.map((matched) => ({
      tagName: 'TEXTAREA',
      matches: () => false,
      closest: (selector: string) => selector === matched ? {} : null,
    }));

    it.each([...classicEditors, ...fallbackEditors, ...modernEditors])(
      'scopes each supported selector to issue and pull request pages: %o',
      (editor) => {
        for (const path of supportedPaths) {
          expect(isSupportedGitHubEditor(editor, path), path).toBe(true);
        }
        for (const path of unsupportedPaths) {
          expect(isSupportedGitHubEditor(editor, path), path).toBe(false);
        }
        expect(isSupportedGitHubEditor(editor)).toBe(false);
      }
    );

    it('rejects unrelated textareas and non-textarea targets on supported pages', () => {
      for (const target of [
        { tagName: 'TEXTAREA', name: 'post_body' },
        { tagName: 'TEXTAREA', className: 'generic-comment-box' },
        { tagName: 'INPUT', name: 'issue[body]' },
        { tagName: 'DIV', className: 'js-comment-field' },
        null, undefined, {},
      ]) {
        expect(isSupportedGitHubEditor(target, supportedPaths[0])).toBe(false);
      }
    });
  });

  describe('extractPastedPlaintext', () => {
    it('extracts plaintext from ClipboardEvent clipboardData', () => {
      const mockEvent = {
        clipboardData: {
          getData: (type: string) => (type === 'text/plain' ? 'pasted secret data' : ''),
        },
      } as unknown as ClipboardEvent;

      expect(extractPastedPlaintext(mockEvent)).toBe('pasted secret data');
    });

    it('returns null if clipboardData is missing or empty', () => {
      const emptyEvent = {
        clipboardData: {
          getData: () => '',
        },
      } as unknown as ClipboardEvent;
      expect(extractPastedPlaintext(emptyEvent)).toBe(null);

      const noDataEvent = {} as unknown as ClipboardEvent;
      expect(extractPastedPlaintext(noDataEvent)).toBe(null);
    });
  });

  describe('isTrustedEvent', () => {
    it('returns true only for trusted user events', () => {
      expect(isTrustedEvent({ isTrusted: true } as Event)).toBe(true);
      expect(isTrustedEvent({ isTrusted: false } as Event)).toBe(false);
      expect(isTrustedEvent({} as Event)).toBe(false);
    });
  });
});
