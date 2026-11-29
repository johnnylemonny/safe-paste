import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initPasteAdapter, PasteSessionCoordinator } from '../../src/adapter/coordinator';
import { initSafePaste } from '../../src/adapter/content-script';
import type { PasteSessionInfo } from '../../src/adapter/session';
import type { DetectionResult } from '../../src/core/types';
import { hasActiveWarningBanner } from '../../src/ui';
import { createMockDocument, MockElement } from '../ui/helpers/mock-dom';

function createMockEditor(initialValue = ''): HTMLTextAreaElement {
  const events: Event[] = [];
  const state = {
    tagName: 'TEXTAREA',
    name: 'issue[body]',
    value: initialValue,
    selectionStart: initialValue.length,
    selectionEnd: initialValue.length,
    isConnected: true,
    setSelectionRange(start: number, end: number) {
      state.selectionStart = start;
      state.selectionEnd = end;
    },
    dispatchEvent(event: Event) {
      events.push(event);
      return true;
    },
    _events: events,
  };
  return state as unknown as HTMLTextAreaElement;
}

function createMockPasteEvent(
  target: unknown,
  pastedText: string,
  isTrusted = true
): { event: ClipboardEvent; preventDefaultCalled: boolean } {
  let preventDefaultCalled = false;
  const event = {
    isTrusted,
    target,
    clipboardData: {
      getData: (type: string) => (type === 'text/plain' ? pastedText : ''),
    },
    preventDefault() {
      preventDefaultCalled = true;
    },
    stopPropagation() {},
  } as unknown as ClipboardEvent;

  return { event, preventDefaultCalled };
}

const waitForDeferredTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('Adapter: PasteSessionCoordinator', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { location: { pathname: '/org/repo/issues/42' } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('does not read clipboard data for unsupported pages or targets', () => {
    const coordinator = new PasteSessionCoordinator();
    const readClipboard = vi.fn();
    const event = { isTrusted: true, target: createMockEditor(), get clipboardData() { readClipboard(); return null; } } as unknown as ClipboardEvent;
    vi.stubGlobal('window', { location: { pathname: '/org/repo/settings' } });
    coordinator.handlePasteEvent(event);
    vi.stubGlobal('window', { location: { pathname: '/org/repo/issues/42' } });
    coordinator.handlePasteEvent({ isTrusted: true, target: { tagName: 'INPUT' }, get clipboardData() { readClipboard(); return null; } } as unknown as ClipboardEvent);
    expect(readClipboard).not.toHaveBeenCalled();
  });

  it('processes trusted paste on supported editor without calling preventDefault and yields safe sessionInfo', async () => {
    const editor = createMockEditor('Header: ');
    editor.selectionStart = 8;
    editor.selectionEnd = 8;

    const mockFindings = [
      {
        id: 'f1',
        category: 'github_pat_classic' as const,
        range: { start: 0, end: 12 },
        mask: 'ghp_••••••••',
        replacementText: '[REDACTED_PAT]',
      },
    ];

    let detectCallCount = 0;
    const mockDetect = (text: string): DetectionResult => {
      detectCallCount++;
      if (text.includes('secret')) {
        return {
          status: 'findings',
          findings: mockFindings,
        };
      }
      return { status: 'clean', findings: [] };
    };

    let sessionInfoReceived: PasteSessionInfo | null = null;
    const coordinator = new PasteSessionCoordinator({
      detectFn: mockDetect,
      onFindings: (sessionInfo) => {
        sessionInfoReceived = sessionInfo;
      },
    });

    const pastedText = 'secret_token_123';
    const { event, preventDefaultCalled } = createMockPasteEvent(editor, pastedText, true);

    // Native browser updates editor value after paste event returns
    coordinator.handlePasteEvent(event);
    expect(preventDefaultCalled).toBe(false);

    // Detection is deferred and not yet called synchronously during event capture
    expect(detectCallCount).toBe(0);

    // Simulate native paste insertion in editor
    editor.value = `Header: ${pastedText}`;

    // Wait for macrotask insertion verification
    await waitForDeferredTask();

    expect(detectCallCount).toBe(1);
    expect(sessionInfoReceived).not.toBeNull();
    // Consumer receives safe metadata only (no raw secrets or snapshot strings)
    expect(sessionInfoReceived!.sessionId).toMatch(/^session_\d+_\d+$/);
    expect(sessionInfoReceived!.editor).toBe(editor);
    expect(sessionInfoReceived!.findings).toEqual(mockFindings);
    expect(sessionInfoReceived).not.toHaveProperty('pastedText');
    expect(sessionInfoReceived).not.toHaveProperty('snapshotValue');

    const session = coordinator.getActiveSession(editor);
    expect(session).toBeDefined();
    expect(session?.status).toBe('active');
    expect(session?.targetRange).toEqual({ start: 8, end: 8 + pastedText.length });
    expect(session?.snapshotValue).toBe(`Header: ${pastedText}`);
    expect(session).not.toHaveProperty('pastedText');

    // Now execute redaction using sessionInfo
    if (sessionInfoReceived) {
      const redactResult = coordinator.executeRedaction(sessionInfoReceived);
      expect(redactResult.success).toBe(true);
      expect(editor.value).toBe('Header: [REDACTED_PAT]_123');
      expect(session?.status).toBe('redacted');
      // Sensitive data must be cleared from the session upon redaction completion
      expect(session?.snapshotValue).toBe('');
    }
  });

  it('immediately invalidates and disposes previous session upon a new paste even if the new paste has no findings', async () => {
    const editor = createMockEditor('');
    const mockFindings = [
      {
        id: 'f1',
        category: 'github_pat_classic' as const,
        range: { start: 0, end: 6 },
        mask: 'ghp_••••••••',
        replacementText: '[REDACTED]',
      },
    ];

    const coordinator = new PasteSessionCoordinator({
      detectFn: (text) =>
        text.includes('secret')
          ? { status: 'findings', findings: mockFindings }
          : { status: 'clean', findings: [] },
    });

    // 1st paste: with secret
    const { event: event1 } = createMockPasteEvent(editor, 'secret1');
    coordinator.handlePasteEvent(event1);
    editor.value = 'secret1';
    editor.selectionStart = 7;
    editor.selectionEnd = 7;
    await waitForDeferredTask();

    const session1 = coordinator.getActiveSession(editor);
    expect(session1?.status).toBe('active');
    expect(session1?.snapshotValue).toBe('secret1');

    // 2nd paste: clean paste with no findings
    const { event: event2 } = createMockPasteEvent(editor, 'clean text');
    coordinator.handlePasteEvent(event2); // New paste starts immediately

    // Session 1 must be immediately dismissed and its sensitive data cleared synchronously on paste
    expect(session1?.status).toBe('dismissed');
    expect(session1?.snapshotValue).toBe('');

    editor.value = 'secret1clean text';
    await waitForDeferredTask();

    // Since 2nd paste was clean, no new session should be active
    expect(coordinator.getActiveSession(editor)).toBeUndefined();
  });

  it('notifies onSessionInvalidated callback when an active session is invalidated by a new paste', async () => {
    const editor = createMockEditor('');
    const invalidated: { id: string; editor: HTMLTextAreaElement }[] = [];

    const mockFindings = [
      {
        id: 'f1',
        category: 'github_pat_classic' as const,
        range: { start: 0, end: 12 },
        mask: 'ghp_••••••••',
        replacementText: '[REDACTED]',
      },
    ];

    const coordinator = new PasteSessionCoordinator({
      detectFn: (text) =>
        text.includes('secret')
          ? { status: 'findings', findings: mockFindings }
          : { status: 'clean', findings: [] },
      onSessionInvalidated: (id, ed) => {
        invalidated.push({ id, editor: ed });
      },
    });

    const { event: event1 } = createMockPasteEvent(editor, 'secret');
    coordinator.handlePasteEvent(event1);
    editor.value = 'secret';
    await waitForDeferredTask();

    const session = coordinator.getActiveSession(editor);
    expect(session).toBeDefined();
    const sessionId = session!.id;
    expect(invalidated.length).toBe(0);

    // Subsequent clean paste immediately invalidates prior session
    const { event: event2 } = createMockPasteEvent(editor, 'clean text');
    coordinator.handlePasteEvent(event2);

    expect(invalidated.length).toBe(1);
    expect(invalidated[0]?.id).toBe(sessionId);
    expect(invalidated[0]?.editor).toBe(editor);
  });

  it('cancels pending paste callback if another paste occurs before macrotask executes', async () => {
    const editor = createMockEditor('');
    let detectCalls = 0;
    const coordinator = new PasteSessionCoordinator({
      detectFn: () => {
        detectCalls++;
        return { status: 'clean', findings: [] };
      },
    });

    const { event: event1 } = createMockPasteEvent(editor, 'fast1');
    coordinator.handlePasteEvent(event1);

    // Immediately paste again before macrotask resolves
    const { event: event2 } = createMockPasteEvent(editor, 'fast2');
    coordinator.handlePasteEvent(event2);

    editor.value = 'fast2';
    await waitForDeferredTask();

    // Only the second paste's deferred callback runs
    expect(detectCalls).toBe(1);
  });

  it('safely rejects session creation if actual inserted content does not match expected value', async () => {
    const editor = createMockEditor('Existing content');
    editor.selectionStart = 8;
    editor.selectionEnd = 8;

    let onFindingsCalled = false;
    const coordinator = new PasteSessionCoordinator({
      detectFn: () => ({
        status: 'findings',
        findings: [
          {
            id: 'f1',
            category: 'github_pat_classic',
            range: { start: 0, end: 5 },
            mask: 'ghp_••••••••',
            replacementText: '[REDACTED]',
          },
        ],
      }),
      onFindings: () => {
        onFindingsCalled = true;
      },
    });

    const { event } = createMockPasteEvent(editor, 'secret', true);
    coordinator.handlePasteEvent(event);

    // Simulate external transformation or cancellation by GitHub/extension:
    editor.value = 'Existing[transformed] content';

    await waitForDeferredTask();

    expect(onFindingsCalled).toBe(false);
    expect(coordinator.getActiveSession(editor)).toBeUndefined();
  });

  it('ensures only the currently active session can execute redaction', async () => {
    const editor = createMockEditor('');
    let capturedSessionInfo: PasteSessionInfo | null = null;
    const coordinator = new PasteSessionCoordinator({
      detectFn: () => ({
        status: 'findings',
        findings: [
          {
            id: 'f1',
            category: 'github_pat_classic',
            range: { start: 0, end: 6 },
            mask: 'ghp_••••••••',
            replacementText: '[REDACTED]',
          },
        ],
      }),
      onFindings: (info) => {
        capturedSessionInfo = info;
      },
    });

    const { event } = createMockPasteEvent(editor, 'secret');
    coordinator.handlePasteEvent(event);
    editor.value = 'secret';
    await waitForDeferredTask();

    expect(capturedSessionInfo).not.toBeNull();

    // Dismiss the session
    coordinator.dismissSession(capturedSessionInfo!.sessionId);

    // Attempting redaction on a dismissed session must be safely rejected
    const redactResult = coordinator.executeRedaction(capturedSessionInfo!.sessionId);
    expect(redactResult.success).toBe(false);
    if (!redactResult.success) {
      expect(redactResult.reason).toBe('invalid_status');
    }
  });

  it('ignores untrusted (programmatic) paste events', async () => {
    const editor = createMockEditor('');
    let onFindingsCalled = false;
    const coordinator = new PasteSessionCoordinator({
      onFindings: () => {
        onFindingsCalled = true;
      },
    });

    const { event } = createMockPasteEvent(editor, 'secret', false); // isTrusted: false
    coordinator.handlePasteEvent(event);
    await waitForDeferredTask();

    expect(onFindingsCalled).toBe(false);
    expect(coordinator.getActiveSession(editor)).toBeUndefined();
  });

  it('ignores unsupported elements (e.g. input fields)', async () => {
    const inputElement = {
      tagName: 'INPUT',
      name: 'issue[title]',
    };

    let onFindingsCalled = false;
    const coordinator = new PasteSessionCoordinator({
      onFindings: () => {
        onFindingsCalled = true;
      },
    });

    const { event } = createMockPasteEvent(inputElement, 'secret', true);
    coordinator.handlePasteEvent(event);
    await waitForDeferredTask();

    expect(onFindingsCalled).toBe(false);
  });

  it('disposes pending paste callbacks, multiple active editors, and timers on idempotent disposeAll()', async () => {
    const editor1 = createMockEditor('');
    const editor2 = createMockEditor('');
    const editorPending = createMockEditor('');
    const invalidated: string[] = [];
    let detectCalls = 0;

    const mockFindings = [
      {
        id: 'f1',
        category: 'github_pat_classic' as const,
        range: { start: 0, end: 6 },
        mask: 'ghp_••••••••',
        replacementText: '[REDACTED]',
      },
    ];

    const coordinator = new PasteSessionCoordinator({
      detectFn: () => {
        detectCalls += 1;
        return { status: 'findings', findings: mockFindings };
      },
      onSessionInvalidated: (id) => {
        invalidated.push(id);
      },
    });

    const { event: e1 } = createMockPasteEvent(editor1, 'secret1');
    coordinator.handlePasteEvent(e1);
    editor1.value = 'secret1';

    const { event: e2 } = createMockPasteEvent(editor2, 'secret2');
    coordinator.handlePasteEvent(e2);
    editor2.value = 'secret2';

    await waitForDeferredTask();

    const s1 = coordinator.getActiveSession(editor1)!;
    const s2 = coordinator.getActiveSession(editor2)!;
    expect(s1.status).toBe('active');
    expect(s2.status).toBe('active');

    // Queue a 3rd pending paste that has not resolved yet
    const { event: e3 } = createMockPasteEvent(editorPending, 'secret3');
    coordinator.handlePasteEvent(e3);
    editorPending.value = 'secret3';
    expect(coordinator.getPendingCount()).toBe(1);

    // First teardown
    coordinator.disposeAll();
    expect(coordinator.isDisposed()).toBe(true);
    expect(coordinator.getPendingCount()).toBe(0);
    expect(coordinator.getActiveSession(editor1)).toBeUndefined();
    expect(coordinator.getActiveSession(editor2)).toBeUndefined();
    expect(coordinator.getSessionById(s1.id)).toBeUndefined();
    expect(coordinator.getSessionById(s2.id)).toBeUndefined();
    expect(s1.status).toBe('dismissed');
    expect(s2.status).toBe('dismissed');
    expect(s1.snapshotValue).toBe('');
    expect(s2.snapshotValue).toBe('');
    expect(invalidated).toEqual([s1.id, s2.id]);

    // Repeated teardown is idempotent
    coordinator.disposeAll();
    expect(invalidated).toEqual([s1.id, s2.id]);

    // Pending paste must not run after teardown
    await waitForDeferredTask();
    expect(detectCalls).toBe(2);
    expect(coordinator.getActiveSession(editorPending)).toBeUndefined();

    // Redaction and new pastes are rejected after teardown
    const redactRes = coordinator.executeRedaction(s1.id);
    expect(redactRes.success).toBe(false);
    const { event: e4 } = createMockPasteEvent(editor1, 'secret4');
    coordinator.handlePasteEvent(e4);
    await waitForDeferredTask();
    expect(detectCalls).toBe(2);
  });

  it('prunes detached editors and rejects stale redaction on detached targets', async () => {
    const editor = createMockEditor('');
    const invalidated: string[] = [];
    const coordinator = new PasteSessionCoordinator({
      detectFn: () => ({
        status: 'findings',
        findings: [
          {
            id: 'f1',
            category: 'github_pat_classic',
            range: { start: 0, end: 6 },
            mask: 'ghp_••••••••',
            replacementText: '[REDACTED]',
          },
        ],
      }),
      onSessionInvalidated: (id) => {
        invalidated.push(id);
      },
    });

    const { event } = createMockPasteEvent(editor, 'secret');
    coordinator.handlePasteEvent(event);
    editor.value = 'secret';
    await waitForDeferredTask();

    const session = coordinator.getActiveSession(editor)!;
    expect(session.status).toBe('active');

    // Detach editor from DOM
    (editor as { isConnected: boolean }).isConnected = false;

    const result = coordinator.executeRedaction(session.id);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.reason).toBe('editor_detached');
    }
    expect(coordinator.getSessionById(session.id)).toBeUndefined();
    expect(coordinator.getActiveSession(editor)).toBeUndefined();
    expect(session.snapshotValue).toBe('');

    // Detached active sessions are also pruned with invalidation callback via disposeDetachedSessions()
    const editor2 = createMockEditor('');
    const { event: event2 } = createMockPasteEvent(editor2, 'secret');
    coordinator.handlePasteEvent(event2);
    editor2.value = 'secret';
    await waitForDeferredTask();

    const session2 = coordinator.getActiveSession(editor2)!;
    (editor2 as { isConnected: boolean }).isConnected = false;
    coordinator.disposeDetachedSessions();

    expect(coordinator.getSessionById(session2.id)).toBeUndefined();
    expect(coordinator.getActiveSession(editor2)).toBeUndefined();
    expect(session2.snapshotValue).toBe('');
    expect(invalidated).toEqual([session2.id]);
  });

  it('resets active sessions on same-document GitHub navigation and cleans up on initPasteAdapter teardown', async () => {
    const listeners = new Map<string, Set<(event: Event) => void>>();
    const mockRoot = {
      addEventListener(type: string, fn: (event: Event) => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: (event: Event) => void) {
        listeners.get(type)?.delete(fn);
      },
      dispatch(type: string, event: Event) {
        for (const fn of listeners.get(type) ?? []) {
          fn(event);
        }
      },
    };

    const invalidated: string[] = [];
    const findingsReceived: PasteSessionInfo[] = [];

    const cleanup = initPasteAdapter({
      root: mockRoot as unknown as Document,
      detectFn: () => ({
        status: 'findings',
        findings: [
          {
            id: 'f1',
            category: 'github_pat_classic',
            range: { start: 0, end: 6 },
            mask: 'ghp_••••••••',
            replacementText: '[REDACTED]',
          },
        ],
      }),
      onFindings: (info) => findingsReceived.push(info),
      onSessionInvalidated: (id) => invalidated.push(id),
    });

    const editor = createMockEditor('');
    const { event: paste1 } = createMockPasteEvent(editor, 'secret');
    mockRoot.dispatch('paste', paste1);
    editor.value = 'secret';
    await waitForDeferredTask();

    expect(findingsReceived.length).toBe(1);

    // Simulate Turbo SPA navigation on GitHub
    mockRoot.dispatch('turbo:visit', {} as Event);
    expect(invalidated).toEqual([findingsReceived[0]!.sessionId]);

    // Paste still works on the new page after SPA navigation
    const editor2 = createMockEditor('');
    const { event: paste2 } = createMockPasteEvent(editor2, 'secret');
    mockRoot.dispatch('paste', paste2);
    editor2.value = 'secret';
    await waitForDeferredTask();
    expect(findingsReceived.length).toBe(2);

    // Full teardown cleans up active session and removes listeners (idempotent)
    cleanup();
    cleanup();
    expect(invalidated).toEqual([
      findingsReceived[0]!.sessionId,
      findingsReceived[1]!.sessionId,
    ]);

    const editor3 = createMockEditor('');
    const { event: paste3 } = createMockPasteEvent(editor3, 'secret');
    mockRoot.dispatch('paste', paste3);
    editor3.value = 'secret';
    await waitForDeferredTask();
    expect(findingsReceived.length).toBe(2);
  });

  it('wires teardown cleanup into initSafePaste', () => {
    const listeners = new Map<string, Set<(event: Event) => void>>();
    const mockRoot = {
      addEventListener(type: string, fn: (event: Event) => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: (event: Event) => void) {
        listeners.get(type)?.delete(fn);
      },
    };

    const cleanup = initSafePaste(mockRoot as unknown as Document);
    expect(listeners.get('paste')?.size).toBe(1);
    expect(listeners.get('turbo:visit')?.size).toBe(1);

    cleanup();
    cleanup();
    expect(listeners.get('paste')?.size).toBe(0);
    expect(listeners.get('turbo:visit')?.size).toBe(0);
  });

  it('cancels pending paste work when turbo:visit fires before detection or session creation', async () => {
    const listeners = new Map<string, Set<(event: Event) => void>>();
    const mockRoot = {
      addEventListener(type: string, fn: (event: Event) => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: (event: Event) => void) {
        listeners.get(type)?.delete(fn);
      },
      dispatch(type: string, event: Event) {
        for (const fn of listeners.get(type) ?? []) {
          fn(event);
        }
      },
    };

    let detectCalls = 0;
    let findingsCalls = 0;
    const cleanup = initPasteAdapter({
      root: mockRoot as unknown as Document,
      detectFn: () => {
        detectCalls += 1;
        return {
          status: 'findings',
          findings: [
            {
              id: 'f1',
              category: 'github_pat_classic',
              range: { start: 0, end: 6 },
              mask: 'ghp_••••••••',
              replacementText: '[REDACTED]',
            },
          ],
        };
      },
      onFindings: () => {
        findingsCalls += 1;
      },
    });

    const editor = createMockEditor('');
    const { event } = createMockPasteEvent(editor, 'secret');
    mockRoot.dispatch('paste', event);
    editor.value = 'secret';

    // Fire navigation before the deferred macrotask executes
    mockRoot.dispatch('turbo:visit', {} as Event);

    await waitForDeferredTask();
    expect(detectCalls).toBe(0);
    expect(findingsCalls).toBe(0);

    cleanup();
  });

  it('unmounts mounted warning banner and clears UI timers and keydown listeners on navigation', () => {
    vi.useFakeTimers();
    try {
      const doc = createMockDocument();
      const mockDocEl = doc as unknown as MockElement;
      const addSpy = vi.spyOn(doc, 'addEventListener');
      const removeSpy = vi.spyOn(doc, 'removeEventListener');
      const container = new MockElement('div');
      const editorElement = new MockElement('TEXTAREA') as MockElement & {
        name?: string;
        value: string;
        selectionStart: number;
        selectionEnd: number;
        isConnected: boolean;
      };
      editorElement.name = 'issue[body]';
      editorElement.value = '';
      editorElement.selectionStart = 0;
      editorElement.selectionEnd = 0;
      editorElement.isConnected = true;
      container.appendChild(editorElement);

      const editor = editorElement as unknown as HTMLTextAreaElement;
      const cleanup = initSafePaste(doc);

      const syntheticPat = `ghp_${'a'.repeat(36)}`;
      const { event } = createMockPasteEvent(editor, syntheticPat);
      mockDocEl.dispatchEvent({ ...event, type: 'paste' } as unknown as { type: string });
      editorElement.value = syntheticPat;

      // Run deferred paste verification -> mounts warning banner
      vi.advanceTimersByTime(0);

      expect(hasActiveWarningBanner(editor)).toBe(true);
      expect(container.children.length).toBe(2); // textarea + banner
      expect(vi.getTimerCount()).toBe(2); // session TTL + banner auto-dismiss
      const keydownAdditions = addSpy.mock.calls.filter(([type]) => type === 'keydown');
      expect(keydownAdditions.length).toBe(1);
      const registeredKeydownHandler = keydownAdditions[0]?.[1];

      // Same-document navigation must unmount banner and clear all timers & UI listeners
      mockDocEl.dispatchEvent({ type: 'turbo:visit' });

      expect(hasActiveWarningBanner(editor)).toBe(false);
      expect(container.children).toEqual([editorElement]);
      expect(vi.getTimerCount()).toBe(0);
      expect(removeSpy).toHaveBeenCalledWith('keydown', registeredKeydownHandler);

      cleanup();
    } finally {
      vi.useRealTimers();
    }
  });

  it('releases snapshotValue when Core redaction fails (failure-closed path)', async () => {
    const editor = createMockEditor('');
    const coordinator = new PasteSessionCoordinator({
      detectFn: () => ({
        status: 'findings',
        findings: [
          {
            id: 'f1',
            category: 'github_pat_classic',
            range: { start: 0, end: 6 },
            mask: 'ghp_••••••••',
            replacementText: '[REDACTED]',
          },
        ],
      }),
      redactFn: () => ({
        success: false,
        reason: 'invalid_range',
        error: 'Invalid range',
      }),
    });

    const { event } = createMockPasteEvent(editor, 'secret');
    coordinator.handlePasteEvent(event);
    editor.value = 'secret';
    await waitForDeferredTask();

    const session = coordinator.getActiveSession(editor)!;
    expect(session.snapshotValue).toBe('secret');

    const result = coordinator.executeRedaction(session.id);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.reason).toBe('stale');
    }
    expect(session.status).toBe('stale');
    expect(session.snapshotValue).toBe('');
    expect(editor.value).toBe('secret');
  });
});
