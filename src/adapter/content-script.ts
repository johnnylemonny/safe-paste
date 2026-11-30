import { dismissWarningBanner, mountWarningBanner } from '../ui';
import { attachCoordinatorLifecycle, PasteSessionCoordinator } from './coordinator';

/**
 * Initializes SafePaste on GitHub pages:
 * 1. Attaches a non-blocking capture-phase paste listener on document.
 * 2. Runs pure client-side detection over pasted plaintext.
 * 3. Mounts an accessible warning banner when findings are present.
 * 4. Enables one-click safe redaction without modifying GitHub textarea rendering.
 * 5. Automatically dismisses stale warning banners when a session is invalidated (e.g. clean paste, navigation, or teardown).
 */
export function initSafePaste(root: Document | HTMLElement = document): () => void {
  const doc =
    typeof (root as Document).createElement === 'function'
      ? (root as Document)
      : ((root as HTMLElement).ownerDocument ?? undefined);

  const coordinator = new PasteSessionCoordinator({
    onFindings: (session) => {
      mountWarningBanner({
        session,
        ...(doc ? { doc } : {}),
        onRedact: (activeSession) => coordinator.executeRedaction(activeSession),
        onDismiss: (activeSession) => coordinator.dismissSession(activeSession),
      });
    },
    onSessionInvalidated: (_sessionId, editor) => {
      dismissWarningBanner(editor);
    },
  });

  return attachCoordinatorLifecycle(coordinator, root);
}

// Auto-initialize when running inside the browser content script
if (typeof document !== 'undefined') {
  initSafePaste();
}
