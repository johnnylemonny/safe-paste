import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import {
  isSupportedGitHubEditor,
  getSupportedGitHubPage,
  extractPastedPlaintext,
  isTrustedEvent,
  SUPPORTED_GITHUB_EDITOR_SELECTORS,
  SUPPORTED_GITHUB_TITLE_SELECTORS,
  MODERN_GITHUB_EDITOR_CONTAINER_SELECTORS,
} from '../../src/adapter/editor';

function pullRequestTitleForm(inputs: string): string {
  return `
    <form data-component="Stack">
      <div data-component="StackItem">
        <div data-component="FormControl">
          <span data-component="TextInput">${inputs}</span>
        </div>
      </div>
    </form>
  `;
}

describe('Adapter: Editor Recognition & Event Helpers', () => {
  const supportedPaths = ['/org/repo/issues/new', '/org/repo/issues/42', '/org/repo/pull/42', '/org/repo/pull/42/files'];
  const unsupportedPaths = ['', '/', 'blank', 'about:blank', '/settings/profile', '/org/repo/settings', '/org/repo', '/org/repo/compare', '/org/repo/compare/main...feature', '/org/repo/commit/abc123', '/org/repo/commits/main', '/org/repo/issues-archive', '/issues/123'];
  const otherEditorPaths = ['/org/repo/discussions/new', '/org/repo/discussions/42', '/org/repo/releases/new', '/org/repo/releases/edit/v1.0'];

  describe('getSupportedGitHubPage', () => {
    it('accepts issue and pull request paths and rejects unrelated or unconfigured paths', () => {
      for (const path of [...supportedPaths, '/org/repo/issues', '/org/repo/issues/42?tab=comments']) {
        expect(getSupportedGitHubPage(path), path).toBe('issue-or-pull-request');
      }
      for (const path of unsupportedPaths) {
        expect(getSupportedGitHubPage(path), path).toBeNull();
      }
      expect(getSupportedGitHubPage()).toBeNull();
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
    const titleEditors = SUPPORTED_GITHUB_TITLE_SELECTORS.map((matched) => ({
      tagName: 'INPUT', type: 'text', matches: (selector: string) => selector === matched,
    }));
    const fallbackTitles = [
      { name: 'issue[title]' }, { name: 'pull_request[title]' },
      { id: 'issue_title' }, { id: 'pull_request_title' },
    ].map((attributes) => ({ tagName: 'INPUT', type: 'text', ...attributes }));
    const newIssuePath = '/necoz-oss/safe-paste/issues/new';
    const newIssueTitle = {
      tagName: 'INPUT',
      type: 'text',
      id: '_R_2n9b7f1cb6_',
      name: null,
      matches: (selector: string) => selector === 'input[type="text"][aria-label="Add a title"][data-component="input"]',
      closest: (selector: string) =>
        selector === 'div[class*="CreateIssueFormTitle"][class*="TitleInputContainer"]' ? {} : null,
    };

    it.each([...classicEditors, ...fallbackEditors, ...modernEditors, ...titleEditors, ...fallbackTitles])(
      'scopes each supported selector to issue and pull request pages: %o',
      (editor) => {
        for (const path of supportedPaths) {
          expect(isSupportedGitHubEditor(editor, path), path).toBe(true);
        }
        for (const path of [...unsupportedPaths, ...otherEditorPaths]) {
          expect(isSupportedGitHubEditor(editor, path), path).toBe(false);
        }
        expect(isSupportedGitHubEditor(editor)).toBe(false);
      }
    );

    it('recognizes the React title input only on the New Issue route', () => {
      expect(isSupportedGitHubEditor(newIssueTitle, newIssuePath)).toBe(true);
      expect(isSupportedGitHubEditor({ ...newIssueTitle, id: '_R_other_' }, newIssuePath)).toBe(true);
      for (const path of [
        ...unsupportedPaths,
        '/necoz-oss/safe-paste/issues',
        '/necoz-oss/safe-paste/issues/21',
        '/necoz-oss/safe-paste/issues/new/extra',
        '/necoz-oss/safe-paste/pull/49',
      ]) {
        expect(isSupportedGitHubEditor(newIssueTitle, path), path).toBe(false);
      }
    });

    it('rejects a matching input outside the title container on the New Issue route', () => {
      const { closest: _closest, ...input } = newIssueTitle;
      const inputInForm = {
        ...input,
        closest: (selector: string) => selector === 'div[class*="CreateIssueFormWrapper"]' ? {} : null,
      };
      expect(isSupportedGitHubEditor(inputInForm, newIssuePath)).toBe(false);
      expect(isSupportedGitHubEditor(input, newIssuePath)).toBe(false);
    });

    it('rejects other inputs even inside the New Issue title container', () => {
      const otherInputSelectors = [
        'input[type="text"][aria-label="Search"][data-component="input"]',
        'input[type="text"][aria-label="Add a title"]',
        'input[type="text"][data-component="input"]',
      ];
      for (const matched of otherInputSelectors) {
        const input = { ...newIssueTitle, matches: (selector: string) => selector === matched };
        expect(isSupportedGitHubEditor(input, newIssuePath), matched).toBe(false);
      }
      expect(isSupportedGitHubEditor({ ...newIssueTitle, type: 'search' }, newIssuePath)).toBe(false);
    });

    const prPath = '/necoz-oss/safe-paste/pull/49';

    it.each([
      [0, '_r_l_'],
      [1, '_r_2h_'],
      [2, '_r_l_'],
      [3, '_r_l_'],
      [3, '_r_2h_'],
      [4, '_r_2h_'],
    ])(
      'recognizes the React PR title with %i wrapper DIVs and ID %s only on numbered PR detail routes',
      (wrapperCount, id) => {
        const { document } = parseHTML(`
          <header data-component="SplitPageLayout.Header">
            ${'<div>'.repeat(wrapperCount)}
              ${pullRequestTitleForm(`<input id="${id}" type="text" data-component="input">`)}
            ${'</div>'.repeat(wrapperCount)}
          </header>
        `);
        const title = document.getElementById(id);
        expect(isSupportedGitHubEditor(title, prPath)).toBe(true);
        expect(isSupportedGitHubEditor(title, `${prPath}/`)).toBe(true);
        for (const path of [
          ...unsupportedPaths,
          newIssuePath,
          '/necoz-oss/safe-paste/issues/49',
          '/necoz-oss/safe-paste/pull',
          '/necoz-oss/safe-paste/pull/edit',
          `${prPath}/files`,
        ]) {
          expect(isSupportedGitHubEditor(title, path), path).toBe(false);
        }
      },
    );

    it('rejects unrelated inputs on the same PR page', () => {
      const { document } = parseHTML(`
        <header data-component="SplitPageLayout.Header">
          ${pullRequestTitleForm(`
            <input id="pr-title" type="text" data-component="input">
            <input id="search" type="text" data-component="input" aria-label="Search">
            <input id="filter" type="text" data-component="input" name="filter">
            <input id="plain-input" type="text">
            <div><input id="nested-input" type="text" data-component="input"></div>
          `)}
          ${pullRequestTitleForm('<input id="assignee" type="text" data-component="input">')
            .replaceAll('form', 'div')}
          ${pullRequestTitleForm('<input id="label" type="text" data-component="input">')
            .replaceAll('span', 'div')}
          <input id="header-input" type="text" data-component="input">
        </header>
        <aside>
          ${pullRequestTitleForm('<input id="reviewer" type="text" data-component="input">')}
        </aside>
      `);

      const matched = Array.from(document.querySelectorAll('input'))
        .filter((input) => isSupportedGitHubEditor(input, prPath))
        .map((input) => input.id);
      expect(matched).toEqual(['pr-title']);
    });

    it('rejects unrelated textareas and non-textarea targets on supported pages', () => {
      for (const target of [
        { tagName: 'TEXTAREA', name: 'post_body' },
        { tagName: 'TEXTAREA', className: 'generic-comment-box' },
        { tagName: 'INPUT', name: 'issue[body]' },
        { tagName: 'INPUT', type: 'password', name: 'issue[title]' },
        { tagName: 'INPUT', type: 'text', name: 'other', closest: () => ({}) },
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
