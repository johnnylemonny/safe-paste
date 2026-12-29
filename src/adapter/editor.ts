export const SUPPORTED_GITHUB_EDITOR_SELECTORS = [
  'textarea#issue_body',
  'textarea[name="issue[body]"]',
  'textarea#new_comment_field',
  'textarea[name="comment[body]"]',
  'textarea.js-comment-field',
] as const;

export const SUPPORTED_GITHUB_TITLE_SELECTORS = [
  'input[name="issue[title]"]',
  'input[name="pull_request[title]"]',
  'input#issue_title',
  'input#pull_request_title',
] as const;

const NEW_ISSUE_TITLE_SELECTOR = 'input[type="text"][aria-label="Add a title"][data-component="input"]';
// Match the CSS module and local class names across build-specific hash changes.
const NEW_ISSUE_TITLE_CONTAINER_SELECTOR = 'div[class*="CreateIssueFormTitle"][class*="TitleInputContainer"]';
const NEW_ISSUE_PATH = /^\/[^/]+\/[^/]+\/issues\/new\/?$/;
const PULL_REQUEST_DETAIL_PATH = /^\/[^/]+\/[^/]+\/pull\/[0-9]+\/?$/;
const ISSUE_OR_PULL_REQUEST_PATH = /^\/[^/]+\/[^/]+\/(?:issues|pull)(?:\/|\?|#|$)/i;
const NEW_DISCUSSION_PATH = /^\/[^/]+\/[^/]+\/discussions\/new\/?$/;
const DISCUSSION_THREAD_PATH = /^\/[^/]+\/[^/]+\/discussions\/[0-9]+\/?$/;
const ORGANIZATION_DISCUSSION_THREAD_PATH = /^\/orgs\/[^/]+\/discussions\/[0-9]+\/?$/;
const ORGANIZATION_NEW_DISCUSSION_PATH = /^\/orgs\/[^/]+\/discussions\/new\/?$/;
const DISCUSSION_COMMENT_FIELD = 'textarea.js-comment-field';
const DISCUSSION_EDIT_CONTAINER = '.js-edit-comment-form-container[data-textarea-id]';
const ORGANIZATION_NEW_DISCUSSION_TITLE =
  'form#new_discussion input[type="text"]#js-discussion-title[name="discussion[title]"]';
const ORGANIZATION_NEW_DISCUSSION_BODY =
  `form#new_discussion .js-previewable-comment-form textarea#js-discussion-body.js-comment-field[name="discussion[body]"]`;
const ORGANIZATION_DISCUSSION_TITLE =
  'form.js-issue-update.js-new-comment-form input[type="text"]#discussion_title[name="discussion[title]"]';
const ORGANIZATION_DISCUSSION_COMMENT =
  `form#new_comment_form.js-new-comment-form .js-previewable-comment-form ${DISCUSSION_COMMENT_FIELD}#new_comment_field[name="comment[body]"]`;
const ORGANIZATION_DISCUSSION_REPLY =
  `.js-discussions-previewable-comment-form-container[data-parent-comment-id] form.js-new-comment-form.js-discussion-comment-form .js-previewable-comment-form ${DISCUSSION_COMMENT_FIELD}[name="comment[body]"]`;
const RELEASE_EDITOR_PATH = /^\/[^/]+\/[^/]+\/releases\/(?:new|edit\/[^/?#]+)\/?$/;
// Match a single base...head compare route (supporting slash branch names and fork colons).
const COMPARE_PULL_REQUEST_PATH =
  /^\/[^/]+\/[^/]+\/compare\/(?!\/)(?:(?!\.\.\.)[^?#\s])+\.\.\.(?:(?!\.\.\.)[^?#\s])+(?<!\/)\/?$/;
const COMPARE_PR_TITLE_SELECTOR =
  'form#new_pull_request.new-pr-form input[type="text"][name="pull_request[title]"]';
const COMPARE_PR_BODY_SELECTOR =
  'form#new_pull_request.new-pr-form textarea#pull_request_body[name="pull_request[body]"]';
const PULL_REQUEST_TITLE_SELECTOR = [
  'header[data-component="SplitPageLayout.Header"] form[data-component="Stack"]',
  'div[data-component="StackItem"]',
  'div[data-component="FormControl"]',
  'span[data-component="TextInput"]',
  'input[type="text"][data-component="input"]:not([name], [aria-label])',
].join(' > ');

export type GitHubEditor = HTMLTextAreaElement | HTMLInputElement;

export const MODERN_GITHUB_EDITOR_CONTAINER_SELECTORS = [
  '[class*="CommentBox"]',
  '[data-component="CommentBox"]',
  '.timeline-comment',
  '.js-comment-form',
] as const;

type GitHubPage =
  | 'issue-or-pull-request'
  | 'compare-pull-request'
  | 'new-discussion'
  | 'discussion-thread'
  | 'organization-new-discussion'
  | 'organization-discussion-thread'
  | 'release-editor';

export function getSupportedGitHubPage(
  pathname = globalThis.window?.location?.pathname ?? ''
): GitHubPage | null {
  // Classify organization paths before matching the repository route shapes.
  if (/^\/orgs\//i.test(pathname)) {
    if (ORGANIZATION_NEW_DISCUSSION_PATH.test(pathname)) return 'organization-new-discussion';
    return ORGANIZATION_DISCUSSION_THREAD_PATH.test(pathname) ? 'organization-discussion-thread' : null;
  }
  if (ISSUE_OR_PULL_REQUEST_PATH.test(pathname)) return 'issue-or-pull-request';
  if (COMPARE_PULL_REQUEST_PATH.test(pathname)) return 'compare-pull-request';
  if (NEW_DISCUSSION_PATH.test(pathname)) return 'new-discussion';
  if (DISCUSSION_THREAD_PATH.test(pathname)) return 'discussion-thread';
  if (RELEASE_EDITOR_PATH.test(pathname)) return 'release-editor';
  return null;
}

function matchesDiscussionEditId(el: Partial<HTMLElement>, containerSelector = DISCUSSION_EDIT_CONTAINER): boolean {
  // The inline edit template receives its textarea ID from the edit container.
  const editContainer = el.closest?.(containerSelector);
  return Boolean(el.id && el.id === editContainer?.getAttribute('data-textarea-id'));
}

function isDiscussionThreadEditor(el: Partial<HTMLElement>): boolean {
  if (el.tagName !== 'TEXTAREA') return false;
  return el.matches?.(`form:is(.js-new-comment-form, .js-discussion-comment-form) ${DISCUSSION_COMMENT_FIELD}`) === true ||
    matchesDiscussionEditId(el);
}

function isOrganizationNewDiscussionEditor(el: Partial<HTMLElement>): boolean {
  return el.matches?.(`${ORGANIZATION_NEW_DISCUSSION_TITLE}, ${ORGANIZATION_NEW_DISCUSSION_BODY}`) === true;
}

function isOrganizationDiscussionEditor(el: Partial<HTMLElement>): boolean {
  if (el.matches?.(`${ORGANIZATION_DISCUSSION_TITLE}, ${ORGANIZATION_DISCUSSION_COMMENT}`)) return true;

  if (el.matches?.(ORGANIZATION_DISCUSSION_REPLY)) {
    const container = el.closest?.('.js-discussions-previewable-comment-form-container[data-parent-comment-id]');
    if (container?.getAttribute('data-parent-comment-id')?.trim()) return true;
  }

  return el.matches?.(`${DISCUSSION_COMMENT_FIELD}[name="discussion[body]"]`) === true &&
    matchesDiscussionEditId(el, `form.js-comment-update ${DISCUSSION_EDIT_CONTAINER}`);
}

function isIssueOrPullRequestEditor(el: Partial<HTMLInputElement>, pathname: string): boolean {
  if (el.tagName === 'INPUT') {
    if (el.type !== 'text') return false;
    if (typeof el.matches === 'function') {
      return (
        SUPPORTED_GITHUB_TITLE_SELECTORS.some((selector) => el.matches!(selector)) ||
        (NEW_ISSUE_PATH.test(pathname) &&
          el.matches(NEW_ISSUE_TITLE_SELECTOR) &&
          Boolean(el.closest?.(NEW_ISSUE_TITLE_CONTAINER_SELECTOR))) ||
        (PULL_REQUEST_DETAIL_PATH.test(pathname) && el.matches(PULL_REQUEST_TITLE_SELECTOR))
      );
    }
    return el.id === 'issue_title' || el.id === 'pull_request_title' ||
      el.name === 'issue[title]' || el.name === 'pull_request[title]';
  }

  if (el.tagName !== 'TEXTAREA') return false;

  // 1. Check classic GitHub issue/comment textarea selectors
  if (typeof el.matches === 'function') {
    for (const selector of SUPPORTED_GITHUB_EDITOR_SELECTORS) {
      if (el.matches(selector)) {
        return true;
      }
    }
  } else {
    const id = el.id ?? '';
    const name = el.name ?? '';
    const className = el.className ?? '';

    if (
      id === 'issue_body' ||
      name === 'issue[body]' ||
      id === 'new_comment_field' ||
      name === 'comment[body]' ||
      className.split(/\s+/).includes('js-comment-field')
    ) {
      return true;
    }
  }

  // 2. Check modern React/Primer CommentBox containers
  if (typeof el.closest === 'function') {
    for (const containerSelector of MODERN_GITHUB_EDITOR_CONTAINER_SELECTORS) {
      if (el.closest(containerSelector)) {
        return true;
      }
    }
  }

  return false;
}

function isComparePullRequestEditor(el: Partial<HTMLElement>): boolean {
  return el.matches?.(`${COMPARE_PR_TITLE_SELECTOR}, ${COMPARE_PR_BODY_SELECTOR}`) === true;
}

/** Checks the pasted-into field against the allowlist for its GitHub page. */
export function isSupportedGitHubEditor(
  target: unknown,
  pathname = globalThis.window?.location?.pathname ?? ''
): target is GitHubEditor {
  if (!target || typeof target !== 'object') return false;
  const el = target as Partial<HTMLInputElement>;

  switch (getSupportedGitHubPage(pathname)) {
    case 'issue-or-pull-request':
      return isIssueOrPullRequestEditor(el, pathname);
    case 'compare-pull-request':
      return isComparePullRequestEditor(el);
    case 'new-discussion':
      return el.matches?.(
        'form :is(input[type="text"]#js-discussion-title, textarea#js-discussion-body)'
      ) === true;
    case 'discussion-thread':
      return isDiscussionThreadEditor(el);
    case 'organization-new-discussion':
      return isOrganizationNewDiscussionEditor(el);
    case 'organization-discussion-thread':
      return isOrganizationDiscussionEditor(el);
    case 'release-editor':
      return el.matches?.('form.js-release-form textarea#release_body') === true;
    default:
      return false;
  }
}

/**
 * Extracts plaintext from a paste ClipboardEvent safely without modifying or blocking it.
 */
export function extractPastedPlaintext(event: ClipboardEvent): string | null {
  const data = event.clipboardData?.getData('text/plain');
  if (!data || data.length === 0) {
    return null;
  }
  return data;
}

/**
 * Validates that an event was initiated directly by user interaction (not synthetic dispatch).
 */
export function isTrustedEvent(event: Event): boolean {
  return event.isTrusted === true;
}
