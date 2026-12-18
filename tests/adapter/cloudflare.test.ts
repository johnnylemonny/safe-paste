import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PasteSessionCoordinator } from '../../src/adapter/coordinator';
import type { PasteSessionInfo } from '../../src/adapter/session';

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

function createMockPasteEvent(target: unknown, pastedText: string) {
  const preventDefault = vi.fn();
  const event = {
    isTrusted: true,
    target,
    clipboardData: {
      getData: (type: string) => (type === 'text/plain' ? pastedText : ''),
    },
    preventDefault,
    stopPropagation() {},
  } as unknown as ClipboardEvent;

  return { event, preventDefault };
}

const waitForDeferredTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const syntheticCfut = 'cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abcd';
const syntheticCfat = 'cfat_0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcddeadbeef';

describe('Adapter: Cloudflare scannable credentials', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { location: { pathname: '/org/repo/issues/42' } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('warns with a fixed mask, redacts both families, and keeps findings secret-free', async () => {
    const editor = createMockEditor('before ');
    editor.selectionStart = 7;
    editor.selectionEnd = 7;
    let sessionInfo: PasteSessionInfo | undefined;
    const coordinator = new PasteSessionCoordinator({
      onFindings: (info) => {
        sessionInfo = info;
      },
    });

    const pasted = `${syntheticCfut} ${syntheticCfat}`;
    const paste = createMockPasteEvent(editor, pasted);
    coordinator.handlePasteEvent(paste.event);
    expect(paste.preventDefault).not.toHaveBeenCalled();
    editor.value = `before ${pasted}`;
    await waitForDeferredTask();

    expect(sessionInfo).toBeDefined();
    expect(sessionInfo!.findings).toHaveLength(2);
    expect(sessionInfo!.findings.map((finding) => finding.category)).toEqual([
      'cloudflare_api_token',
      'cloudflare_api_token',
    ]);
    expect(sessionInfo!.findings.every((finding) => finding.mask === 'cf*_••••••••')).toBe(true);
    expect(JSON.stringify(sessionInfo!.findings)).not.toContain(syntheticCfut);
    expect(JSON.stringify(sessionInfo!.findings)).not.toContain(syntheticCfat);
    expect(sessionInfo).not.toHaveProperty('pastedText');
    expect(sessionInfo).not.toHaveProperty('snapshotValue');

    expect(coordinator.executeRedaction(editor).success).toBe(true);
    expect(editor.value).toBe(
      'before [REDACTED_CLOUDFLARE_TOKEN] [REDACTED_CLOUDFLARE_TOKEN]',
    );
    coordinator.disposeAll();
  });

  it('leaves editor text unchanged when a Cloudflare warning is dismissed', async () => {
    const editor = createMockEditor('');
    const coordinator = new PasteSessionCoordinator();
    const paste = createMockPasteEvent(editor, syntheticCfut);
    coordinator.handlePasteEvent(paste.event);
    editor.value = syntheticCfut;
    await waitForDeferredTask();

    const session = coordinator.getActiveSession(editor);
    expect(session).toBeDefined();
    coordinator.dismissSession(session!);
    expect(coordinator.getActiveSession(editor)).toBeUndefined();
    expect(coordinator.executeRedaction(session!).success).toBe(false);
    expect(editor.value).toBe(syntheticCfut);
    coordinator.disposeAll();
  });
});
