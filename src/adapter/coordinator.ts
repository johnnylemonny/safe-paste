import { detect } from '../core/detect';
import { redact } from '../core/redact';
import type { DetectionResult, RedactionResult } from '../core/types';
import { extractPastedPlaintext, isSupportedGitHubEditor, isTrustedEvent } from './editor';
import { applyRedactionToEditor, type ReplacementResult } from './replacement';
import {
  createPasteSession,
  disposePasteSession,
  getSessionPastedText,
  type PasteSession,
  type PasteSessionInfo,
  type SessionStatus,
} from './session';

export interface AdapterOptions {
  readonly root?: Document | HTMLElement;
  readonly detectFn?: (text: string) => DetectionResult;
  readonly redactFn?: (text: string, targets: Parameters<typeof redact>[1]) => RedactionResult;
  readonly onFindings?: (sessionInfo: PasteSessionInfo) => void;
  readonly onSessionInvalidated?: (sessionId: string, editor: HTMLTextAreaElement) => void;
}

export type SessionTarget =
  | string
  | HTMLTextAreaElement
  | PasteSession
  | PasteSessionInfo;

interface PendingPasteWork {
  readonly timer: ReturnType<typeof setTimeout>;
  readonly cancel: () => void;
}

export class PasteSessionCoordinator {
  private readonly activeSessions = new WeakMap<HTMLTextAreaElement, PasteSession>();
  private readonly sessionsById = new Map<string, PasteSession>();
  private readonly pendingTimeouts = new Map<HTMLTextAreaElement, PendingPasteWork>();
  private readonly sessionTtlTimeouts = new Map<string, ReturnType<typeof setTimeout>>();
  private disposed = false;

  private readonly detectFn: (text: string) => DetectionResult;
  private readonly redactFn: (text: string, targets: Parameters<typeof redact>[1]) => RedactionResult;
  private readonly onFindings: ((sessionInfo: PasteSessionInfo) => void) | undefined;
  private readonly onSessionInvalidated: ((sessionId: string, editor: HTMLTextAreaElement) => void) | undefined;

  constructor(options: AdapterOptions = {}) {
    this.detectFn = options.detectFn ?? detect;
    this.redactFn = options.redactFn ?? redact;
    this.onFindings = options.onFindings;
    this.onSessionInvalidated = options.onSessionInvalidated;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public getActiveSession(editor: HTMLTextAreaElement): PasteSession | undefined {
    return this.activeSessions.get(editor);
  }

  public getSessionById(sessionId: string): PasteSession | undefined {
    return this.sessionsById.get(sessionId);
  }

  public getPendingCount(): number {
    return this.pendingTimeouts.size;
  }

  /**
   * Centralized disposal helper: cancels timers, removes session mappings,
   * transitions status, notifies invalidation listeners, and clears sensitive in-memory strings.
   */
  public disposeSession(session: PasteSession, status: SessionStatus = 'dismissed'): void {
    const wasActive = session.status === 'active';
    const ttlTimer = this.sessionTtlTimeouts.get(session.id);
    if (ttlTimer !== undefined) {
      clearTimeout(ttlTimer);
      this.sessionTtlTimeouts.delete(session.id);
    }

    this.sessionsById.delete(session.id);
    if (this.activeSessions.get(session.editor) === session) {
      this.activeSessions.delete(session.editor);
    }

    disposePasteSession(session, status);

    if (wasActive && typeof this.onSessionInvalidated === 'function') {
      this.onSessionInvalidated(session.id, session.editor);
    }
  }

  /**
   * Disposes any active sessions whose target editor is no longer connected to the DOM.
   *
   * Trade-off: SafePaste intentionally avoids a global MutationObserver on document.body
   * to prevent per-mutation overhead on GitHub. Detached editors are bounded by the 60s TTL,
   * navigation resets, teardown, pre-write `isConnected` checks, and pruning on subsequent pastes.
   */
  public disposeDetachedSessions(): void {
    for (const session of Array.from(this.sessionsById.values())) {
      if (typeof session.editor.isConnected === 'boolean' && !session.editor.isConnected) {
        this.disposeSession(session, 'stale');
      }
    }
  }

  /**
   * Cancels all pending paste callbacks, disposes all active sessions,
   * clears timers and indexes, and invalidates mounted warnings without
   * permanently disabling the coordinator (e.g. on same-document navigation).
   */
  public resetSessions(): void {
    for (const pending of this.pendingTimeouts.values()) {
      pending.cancel();
    }
    this.pendingTimeouts.clear();

    for (const session of Array.from(this.sessionsById.values())) {
      this.disposeSession(session, 'dismissed');
    }

    for (const ttlTimer of this.sessionTtlTimeouts.values()) {
      clearTimeout(ttlTimer);
    }
    this.sessionTtlTimeouts.clear();
    this.sessionsById.clear();
  }

  /**
   * Idempotent coordinator-wide teardown: permanently disables the coordinator
   * and disposes all pending callbacks, active sessions, timers, and UI warnings.
   */
  public disposeAll(): void {
    this.disposed = true;
    this.resetSessions();
  }

  public handlePasteEvent(event: ClipboardEvent): void {
    if (this.disposed) {
      return;
    }

    // Prune any sessions for editors removed from DOM
    this.disposeDetachedSessions();

    // 1. Validate user-initiated trusted event
    if (!isTrustedEvent(event)) {
      return;
    }

    const target = event.target;
    // 2. Validate supported GitHub editor
    if (!isSupportedGitHubEditor(target)) {
      return;
    }

    const editor: HTMLTextAreaElement = target;

    // 3. Centralized immediate invalidation on new supported paste:
    // Any new paste immediately cancels pending callbacks and invalidates prior sessions on this editor.
    const pendingWork = this.pendingTimeouts.get(editor);
    if (pendingWork !== undefined) {
      pendingWork.cancel();
      this.pendingTimeouts.delete(editor);
    }

    const existingSession = this.activeSessions.get(editor);
    if (existingSession) {
      this.disposeSession(existingSession, 'dismissed');
    }

    // 4. Extract plaintext without blocking or modifying native paste
    let pastedText: string | null = extractPastedPlaintext(event);
    if (!pastedText) {
      return;
    }

    // 5. Capture pre-paste editor state for the single macrotask verification
    let prePasteValue: string | null = editor.value;
    const preSelectionStart = editor.selectionStart ?? 0;
    const preSelectionEnd = editor.selectionEnd ?? preSelectionStart;

    const releasePendingCaptures = () => {
      pastedText = null;
      prePasteValue = null;
    };

    // 6. Defer verification and detection until after native browser insertion finishes
    const timer = setTimeout(() => {
      this.pendingTimeouts.delete(editor);

      const capturedPasted = pastedText;
      const capturedPrePaste = prePasteValue;
      releasePendingCaptures();

      if (this.disposed || capturedPasted === null || capturedPrePaste === null) {
        return;
      }

      // If editor was detached or replaced during paste, abort
      if (typeof editor.isConnected === 'boolean' && !editor.isConnected) {
        return;
      }

      // Verify the exact expected insertion before creating a session
      const expectedValue =
        capturedPrePaste.slice(0, preSelectionStart) +
        capturedPasted +
        capturedPrePaste.slice(preSelectionEnd);

      if (editor.value !== expectedValue) {
        return;
      }

      // Run detection over verified pasted plaintext
      const detection = this.detectFn(capturedPasted);
      if (detection.status !== 'findings' || detection.findings.length === 0) {
        return;
      }

      const targetRange = {
        start: preSelectionStart,
        end: preSelectionStart + capturedPasted.length,
      };

      // Create new session (retaining only snapshotValue, not a duplicate pastedText copy)
      const session = createPasteSession({
        editor,
        targetRange,
        snapshotValue: expectedValue,
        findings: detection.findings,
      });

      this.activeSessions.set(editor, session);
      this.sessionsById.set(session.id, session);

      // Schedule automated TTL expiration and disposal
      const ttlTimer = setTimeout(() => {
        this.disposeSession(session, 'expired');
      }, session.ttlMs);
      this.sessionTtlTimeouts.set(session.id, ttlTimer);

      // Notify consumer / UI with safe metadata only (no raw secrets or full snapshots)
      if (typeof this.onFindings === 'function') {
        const sessionInfo: PasteSessionInfo = {
          sessionId: session.id,
          editor: session.editor,
          findings: session.findings,
        };
        this.onFindings(sessionInfo);
      }
    }, 0);

    this.pendingTimeouts.set(editor, {
      timer,
      cancel: () => {
        clearTimeout(timer);
        releasePendingCaptures();
      },
    });
  }

  private resolveSession(target: SessionTarget): PasteSession | undefined {
    if (typeof target === 'string') {
      return this.sessionsById.get(target);
    }
    if (typeof (target as HTMLTextAreaElement).tagName === 'string') {
      return this.activeSessions.get(target as HTMLTextAreaElement);
    }
    if (typeof (target as PasteSessionInfo).sessionId === 'string') {
      return this.sessionsById.get((target as PasteSessionInfo).sessionId);
    }
    if (typeof (target as PasteSession).id === 'string') {
      return this.sessionsById.get((target as PasteSession).id);
    }
    return undefined;
  }

  /**
   * Executes redaction for an active session. Ensures that only the currently active
   * session can perform redaction and releases sensitive data immediately upon completion.
   */
  public executeRedaction(target: SessionTarget, now?: number): ReplacementResult {
    const session = this.resolveSession(target);

    if (this.disposed) {
      if (session) {
        this.disposeSession(session, session.status);
      }
      return {
        success: false,
        reason: 'invalid_status',
        error: 'The redaction session is no longer active.',
      };
    }

    // Validate that session exists, is active, and is the current active session for its editor
    if (
      !session ||
      session.status !== 'active' ||
      this.activeSessions.get(session.editor) !== session
    ) {
      if (session) {
        this.disposeSession(session, session.status);
      }
      return {
        success: false,
        reason: 'invalid_status',
        error: 'The redaction session is no longer active.',
      };
    }

    const redactionTargets = session.findings.map((f) => ({
      range: f.range,
      replacementText: f.replacementText,
    }));

    const pastedText = getSessionPastedText(session);
    const redaction = this.redactFn(pastedText, redactionTargets);
    if (!redaction.success) {
      this.disposeSession(session, 'stale');
      return {
        success: false,
        reason: 'stale',
        error: `Core redaction failed: ${redaction.error}`,
      };
    }

    const result = applyRedactionToEditor(session, redaction.text, now);

    // Release sensitive data immediately upon completion (success or error)
    this.disposeSession(session, result.success ? 'redacted' : 'stale');

    return result;
  }

  /**
   * Dismisses an active session and immediately clears retained sensitive data.
   */
  public dismissSession(target: SessionTarget): void {
    const session = this.resolveSession(target);
    if (session) {
      this.disposeSession(session, 'dismissed');
    }
  }
}

/**
 * Attaches paste, navigation, and teardown lifecycle listeners for a coordinator.
 * Returns an idempotent cleanup function that removes listeners and disposes all sessions.
 */
export function attachCoordinatorLifecycle(
  coordinator: PasteSessionCoordinator,
  root: Document | HTMLElement = document
): () => void {
  let cleanedUp = false;

  const pasteListener = (event: Event) => {
    coordinator.handlePasteEvent(event as ClipboardEvent);
  };

  const navigationListener = () => {
    coordinator.resetSessions();
  };

  root.addEventListener('paste', pasteListener, { capture: true });
  root.addEventListener('turbo:visit', navigationListener);
  root.addEventListener('turbo:before-cache', navigationListener);
  root.addEventListener('pjax:start', navigationListener);

  const win =
    typeof window !== 'undefined' && typeof window.addEventListener === 'function'
      ? window
      : undefined;
  if (win) {
    win.addEventListener('popstate', navigationListener);
    win.addEventListener('pagehide', navigationListener);
  }

  return () => {
    if (cleanedUp) {
      return;
    }
    cleanedUp = true;

    root.removeEventListener('paste', pasteListener, { capture: true });
    root.removeEventListener('turbo:visit', navigationListener);
    root.removeEventListener('turbo:before-cache', navigationListener);
    root.removeEventListener('pjax:start', navigationListener);

    if (win) {
      win.removeEventListener('popstate', navigationListener);
      win.removeEventListener('pagehide', navigationListener);
    }

    coordinator.disposeAll();
  };
}

/**
 * Initializes global delegated paste handling on document.
 */
export function initPasteAdapter(options: AdapterOptions = {}): () => void {
  const coordinator = new PasteSessionCoordinator(options);
  const root = options.root ?? document;
  return attachCoordinatorLifecycle(coordinator, root);
}
