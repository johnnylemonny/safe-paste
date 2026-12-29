import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PasteSessionCoordinator } from '../../src/adapter/coordinator';
import { getSupportedGitHubPage, isSupportedGitHubEditor } from '../../src/adapter/editor';

const fixtures = {
  newDiscussion: 'discussion-new.html',
  discussionThread: 'discussion-thread.html',
  organizationNew: 'organization-discussion-new.html',
  organizationDiscussion: 'organization-discussion-thread.html',
  organizationReply: 'organization-discussion-reply.html',
  organizationBody: 'organization-discussion-body-edit.html',
  releaseEditor: 'release-editor.html',
};

function loadFixture(fixture: keyof typeof fixtures): Document {
  const html = readFileSync(new URL(`./fixtures/${fixtures[fixture]}`, import.meta.url), 'utf8');
  return parseHTML(html).document;
}

const newDiscussionPath = '/org/repo/discussions/new';
const discussionPath = '/org/repo/discussions/42';
const organizationNewPath = '/orgs/necoz-oss/discussions/new';
const organizationDiscussionPath = '/orgs/necoz-oss/discussions/6';
const organizationBodyPath = '/orgs/necoz-oss/discussions/7';
const newReleasePath = '/org/repo/releases/new';
const editReleasePath = '/org/repo/releases/edit/v1.2.3';

describe('Discussion and Release editor allowlist', () => {
  it.each([
    [newDiscussionPath, 'new-discussion'],
    [discussionPath, 'discussion-thread'],
    [organizationNewPath, 'organization-new-discussion'],
    ['/orgs/Octo-Works/discussions/new', 'organization-new-discussion'],
    [organizationDiscussionPath, 'organization-discussion-thread'],
    [organizationBodyPath, 'organization-discussion-thread'],
    ['/orgs/Octo-Works/discussions/9382', 'organization-discussion-thread'],
    [newReleasePath, 'release-editor'],
    [editReleasePath, 'release-editor'],
    ['/org/repo/releases/edit/pkg%2Fv1.2.3', 'release-editor'],
  ])('recognizes the exact pathname %s', (pathname, page) => {
    expect(getSupportedGitHubPage(pathname)).toBe(page);
    expect(getSupportedGitHubPage(`${pathname}/`)).toBe(page);
  });

  it.each([
    '/org/repo/discussions',
    '/org/repo/discussions/new/choose',
    '/org/repo/discussions/42/edit',
    '/org/repo/discussions/42/comments/172',
    '/org/repo/discussions/categories/help',
    '/org/repo/discussions/42abc',
    '/org/repo/releases',
    '/org/repo/releases/tag/v1.2.3',
    '/org/repo/releases/latest',
    '/org/repo/releases/new/extra',
    '/org/repo/releases/editor/v1.2.3',
    '/org/repo/releases/edit/',
    '/org/repo/releases/edit/v1.2.3/extra',
    '/org/repo/settings',
    '/org/repo/tree/main/releases/new',
  ])('ignores %s even with editor markup present', (pathname) => {
    const doc = loadFixture('releaseEditor');
    expect(getSupportedGitHubPage(pathname)).toBeNull();
    expect(isSupportedGitHubEditor(doc.getElementById('release_body'), pathname)).toBe(false);
  });

  const editorCases = [
    { fixture: 'newDiscussion', pathname: newDiscussionPath, selectors: ['#js-discussion-title', '#js-discussion-body'] },
    { fixture: 'discussionThread', pathname: discussionPath, selectors: ['[data-editor="edit-discussion"]', '[data-editor="reply"]', '[data-editor="edit-comment"]', '[data-editor="comment"]'] },
    { fixture: 'releaseEditor', pathname: newReleasePath, selectors: ['#release_body'] },
    { fixture: 'releaseEditor', pathname: editReleasePath, selectors: ['#release_body'] },
  ] as const;

  it.each(editorCases)('recognizes only its writing fields on $pathname', ({ fixture, pathname, selectors }) => {
    const doc = loadFixture(fixture);
    const accepted = Array.from(doc.querySelectorAll('input, textarea, [contenteditable]'))
      .filter((target) => isSupportedGitHubEditor(target, pathname));
    expect(accepted).toEqual(selectors.map((selector) => doc.querySelector(selector)));

    for (const otherPath of [newDiscussionPath, discussionPath, newReleasePath, '/org/repo/settings']) {
      if (getSupportedGitHubPage(otherPath) === getSupportedGitHubPage(pathname)) continue;
      for (const target of accepted) {
        expect(isSupportedGitHubEditor(target, otherPath), otherPath).toBe(false);
      }
    }
  });

  it('matches inline edit IDs by reference across different IDs and wrappers', () => {
    const doc = loadFixture('discussionThread');
    const editor = doc.querySelector<HTMLTextAreaElement>('[data-editor="edit-discussion"]')!;
    const container = editor.parentElement!;
    const wrapper = doc.createElement('div');
    container.append(wrapper);
    wrapper.append(editor);
    editor.id = '_R_other_';

    expect(isSupportedGitHubEditor(editor, discussionPath)).toBe(false);
    container.setAttribute('data-textarea-id', editor.id);
    expect(isSupportedGitHubEditor(editor, discussionPath)).toBe(true);
    container.removeAttribute('data-textarea-id');
    expect(isSupportedGitHubEditor(editor, discussionPath)).toBe(false);
  });

  it('requires the form context for new Discussion and Release fields', () => {
    for (const { fixture, pathname, selectors } of editorCases) {
      if (fixture === 'discussionThread') continue;
      const doc = loadFixture(fixture);
      for (const selector of selectors) {
        const editor = doc.querySelector(selector)!;
        doc.querySelector('main')!.append(editor);
        expect(isSupportedGitHubEditor(editor, pathname), selector).toBe(false);
      }
    }
  });
});

describe('Organization Discussion editors', () => {
  it.each([
    { fixture: 'organizationNew', pathname: organizationNewPath, selectors: ['#js-discussion-title', '#js-discussion-body'] },
    { fixture: 'organizationNew', pathname: '/orgs/Octo-Works/discussions/new', selectors: ['#js-discussion-title', '#js-discussion-body'] },
    { fixture: 'organizationDiscussion', pathname: organizationDiscussionPath, selectors: ['#discussion_title', '#new_comment_field'] },
    { fixture: 'organizationReply', pathname: organizationDiscussionPath, selectors: ['#discussion-20343577-comment', '#new_comment_field'] },
    { fixture: 'organizationBody', pathname: organizationBodyPath, selectors: ['[id="discussion-11428304-body"]'] },
    { fixture: 'organizationDiscussion', pathname: '/orgs/Octo-Works/discussions/9382', selectors: ['#discussion_title', '#new_comment_field'] },
  ] as const)('recognizes only the observed writing fields on $pathname', ({ fixture, pathname, selectors }) => {
    const doc = loadFixture(fixture);
    const accepted = Array.from(doc.querySelectorAll('input, textarea'))
      .filter((target) => isSupportedGitHubEditor(target, pathname));
    expect(accepted).toEqual(selectors.map((selector) => doc.querySelector(selector)));
  });

  it.each([
    '/orgs/necoz-oss/discussions',
    '/orgs/necoz-oss/discussions/new/choose',
    '/orgs/necoz-oss/discussions/new/extra',
    '/orgs/necoz-oss/discussions/categories/announcements',
    '/orgs/necoz-oss/discussions/categories/help',
    '/orgs/necoz-oss/discussions/6/edit',
    '/orgs/necoz-oss/discussions/6x',
    '/orgs/necoz-oss/people',
    '/orgs/necoz-oss/issues/6',
    '/orgs/necoz-oss/pull/6',
    '/orgs/necoz-oss/releases/new',
  ])('ignores organization editor markup on %s', (pathname) => {
    expect(getSupportedGitHubPage(pathname)).toBeNull();
    for (const fixture of ['organizationNew', 'organizationDiscussion', 'organizationReply', 'organizationBody', 'newDiscussion'] as const) {
      const doc = loadFixture(fixture);
      for (const field of doc.querySelectorAll('input, textarea')) {
        expect(isSupportedGitHubEditor(field, pathname)).toBe(false);
      }
    }
  });

  it('requires form#new_discussion and previewable body wrapper for new org discussions', () => {
    const doc = loadFixture('organizationNew');
    const title = doc.querySelector<HTMLInputElement>('form#new_discussion #js-discussion-title')!;
    const body = doc.querySelector<HTMLTextAreaElement>('form#new_discussion #js-discussion-body')!;
    body.closest('.js-previewable-comment-form')!.classList.remove('js-previewable-comment-form');
    expect(isSupportedGitHubEditor(body, organizationNewPath)).toBe(false);
    expect(isSupportedGitHubEditor(title, organizationNewPath)).toBe(true);

    const form = doc.getElementById('new_discussion')!;
    form.id = 'other_form';
    expect(isSupportedGitHubEditor(title, organizationNewPath)).toBe(false);
  });

  it('tolerates alternate comment IDs and wrappers on org discussion replies', () => {
    const doc = loadFixture('organizationReply');
    const reply = doc.querySelector<HTMLTextAreaElement>('#discussion-20343577-comment')!;
    const container = reply.closest('.js-discussions-previewable-comment-form-container')!;
    container.setAttribute('data-parent-comment-id', '987654321');
    reply.id = 'discussion-987654321-comment';
    const wrapper = doc.createElement('div');
    reply.parentElement!.append(wrapper);
    wrapper.append(reply);

    expect(isSupportedGitHubEditor(reply, organizationDiscussionPath)).toBe(true);
    container.setAttribute('data-parent-comment-id', '   ');
    expect(isSupportedGitHubEditor(reply, organizationDiscussionPath)).toBe(false);
  });

  it('requires the title ID, name, and update form', () => {
    const doc = loadFixture('organizationDiscussion');
    const title = doc.querySelector<HTMLInputElement>('#discussion_title')!;
    title.name = 'issue[title]';
    expect(isSupportedGitHubEditor(title, organizationDiscussionPath)).toBe(false);
    title.name = 'discussion[title]';
    title.id = 'unrelated-title';
    expect(isSupportedGitHubEditor(title, organizationDiscussionPath)).toBe(false);
    title.id = 'discussion_title';
    title.closest('form')!.classList.remove('js-issue-update');
    expect(isSupportedGitHubEditor(title, organizationDiscussionPath)).toBe(false);
  });

  it('scopes the comment field to its previewable new-comment form', () => {
    const doc = loadFixture('organizationDiscussion');
    const comment = doc.querySelector<HTMLTextAreaElement>('#new_comment_field')!;
    comment.closest('.js-previewable-comment-form')!.classList.remove('js-previewable-comment-form');
    expect(isSupportedGitHubEditor(comment, organizationDiscussionPath)).toBe(false);
  });

  it('compares the body textarea ID to its enclosing reference inside the update form', () => {
    const doc = loadFixture('organizationBody');
    const editor = doc.querySelector<HTMLTextAreaElement>('form textarea[name="discussion[body]"]')!;
    const container = editor.parentElement!;
    editor.id = 'discussion-84512-body';
    expect(isSupportedGitHubEditor(editor, organizationBodyPath)).toBe(false);

    const wrapper = doc.createElement('div');
    container.append(wrapper);
    wrapper.append(editor);
    container.setAttribute('data-textarea-id', editor.id);
    expect(isSupportedGitHubEditor(editor, organizationBodyPath)).toBe(true);
    container.removeAttribute('data-textarea-id');
    expect(isSupportedGitHubEditor(editor, organizationBodyPath)).toBe(false);
  });
});

describe('Paste and redaction on the new editor surfaces', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    { fixture: 'newDiscussion', pathname: newDiscussionPath, selector: '#js-discussion-title', separator: '' },
    { fixture: 'newDiscussion', pathname: newDiscussionPath, selector: '#js-discussion-body', separator: '\n' },
    { fixture: 'discussionThread', pathname: discussionPath, selector: '[data-editor="comment"]', separator: '\n' },
    { fixture: 'organizationNew', pathname: organizationNewPath, selector: 'form#new_discussion #js-discussion-title', separator: '' },
    { fixture: 'organizationNew', pathname: organizationNewPath, selector: 'form#new_discussion #js-discussion-body', separator: '\n' },
    { fixture: 'organizationDiscussion', pathname: organizationDiscussionPath, selector: '#discussion_title', separator: '' },
    { fixture: 'organizationDiscussion', pathname: organizationDiscussionPath, selector: '#new_comment_field', separator: '\n' },
    { fixture: 'organizationReply', pathname: organizationDiscussionPath, selector: '#discussion-20343577-comment', separator: '\n' },
    { fixture: 'organizationBody', pathname: organizationBodyPath, selector: 'form textarea[name="discussion[body]"]', separator: '\n' },
    { fixture: 'releaseEditor', pathname: editReleasePath, selector: '#release_body', separator: '\n' },
  ] as const)('verifies native insertion and authorizes one redaction for $selector', ({
    fixture, pathname, selector, separator,
  }) => {
    vi.useFakeTimers();
    const doc = loadFixture(fixture);
    const editor = doc.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    vi.stubGlobal('window', { location: { pathname } });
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
      coordinator.handlePasteEvent({ ...paste, isTrusted: false } as unknown as ClipboardEvent);
      expect(readClipboard).not.toHaveBeenCalled();

      coordinator.handlePasteEvent(paste as unknown as ClipboardEvent);
      expect(preventDefault).not.toHaveBeenCalled();
      expect(editor.value).toBe('before OLD after');
      editor.value = `before line ${separator}${secret} extra after`;
      vi.advanceTimersByTime(0);
      expect(onFindings).not.toHaveBeenCalled();

      editor.value = 'before OLD after';
      coordinator.handlePasteEvent(paste as unknown as ClipboardEvent);
      editor.value = `before line ${separator}${secret} after`;
      vi.advanceTimersByTime(0);
      expect(onFindings).toHaveBeenCalledOnce();
      expect(onFindings.mock.calls[0]?.[0].findings[0].mask).toBe('ghp_••••••••');
      const dismissed = coordinator.getActiveSession(editor)!;
      coordinator.dismissSession(dismissed);
      expect(coordinator.getActiveSession(editor)).toBeUndefined();
      expect(coordinator.executeRedaction(dismissed).success).toBe(false);
      expect(editor.value).toBe(`before line ${separator}${secret} after`);

      editor.value = 'before OLD after';
      coordinator.handlePasteEvent(paste as unknown as ClipboardEvent);
      editor.value = `before line ${separator}${secret} after`;
      vi.advanceTimersByTime(0);
      const firstSession = coordinator.getActiveSession(editor)!;
      editor.value += ' edited';
      expect(coordinator.executeRedaction(firstSession)).toMatchObject({ success: false, reason: 'stale' });
      expect(editor.value).toBe(`before line ${separator}${secret} after edited`);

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
