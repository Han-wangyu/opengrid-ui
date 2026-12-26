import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolvePopupEventSource, resolvePopupRestoreTarget } from './popup-open-utils';

class FakeHTMLElement {
  constructor(private readonly insidePopup = false) {}

  closest(selector: string): boolean {
    expect(selector).toBe('.og-column-menu, .og-chooser-dialog');
    return this.insidePopup;
  }
}

function activeRequest(restoreTarget: FakeHTMLElement, kind?: 'menu' | 'chooser') {
  return { restoreTarget, ...(kind ? { kind } : {}) } as unknown as Parameters<typeof resolvePopupRestoreTarget>[0];
}

afterEach(() => vi.unstubAllGlobals());

describe('round218 popup restore target', () => {
  it('prefers a live external element focused before reopening a popup', () => {
    const prior = new FakeHTMLElement();
    const external = new FakeHTMLElement();
    vi.stubGlobal('HTMLElement', FakeHTMLElement);
    vi.stubGlobal('document', { activeElement: external });

    expect(resolvePopupRestoreTarget(activeRequest(prior))).toBe(external);
  });

  it('keeps the prior target when focus remains inside a popup', () => {
    const prior = new FakeHTMLElement();
    const active = new FakeHTMLElement(true);
    vi.stubGlobal('HTMLElement', FakeHTMLElement);
    vi.stubGlobal('document', { activeElement: active });

    expect(resolvePopupRestoreTarget(activeRequest(prior))).toBe(prior);
  });

  it('keeps the prior target when focus is on body', () => {
    const prior = new FakeHTMLElement();
    const body = new FakeHTMLElement();
    vi.stubGlobal('HTMLElement', FakeHTMLElement);
    vi.stubGlobal('document', { activeElement: body, body });

    expect(resolvePopupRestoreTarget(activeRequest(prior))).toBe(prior);
  });

  it('uses live external focus as the direct chooser event source', () => {
    const prior = new FakeHTMLElement();
    const external = new FakeHTMLElement();
    vi.stubGlobal('HTMLElement', FakeHTMLElement);
    vi.stubGlobal('document', { activeElement: external });

    expect(resolvePopupEventSource(activeRequest(prior, 'chooser'))).toBe(external);
  });

  it('uses the active menu item for a direct menu-to-chooser API call', () => {
    const prior = new FakeHTMLElement();
    const menuItem = new FakeHTMLElement(true);
    vi.stubGlobal('HTMLElement', FakeHTMLElement);
    vi.stubGlobal('document', { activeElement: menuItem });

    expect(resolvePopupEventSource(activeRequest(prior, 'menu'))).toBe(menuItem);
  });

  it('uses body for a repeated chooser while focus stays in the old chooser', () => {
    const prior = new FakeHTMLElement();
    const search = new FakeHTMLElement(true);
    vi.stubGlobal('HTMLElement', FakeHTMLElement);
    vi.stubGlobal('document', { activeElement: search });

    expect(resolvePopupEventSource(activeRequest(prior, 'chooser'))).toBeUndefined();
  });

  it('uses body when focus is already on body', () => {
    const body = new FakeHTMLElement();
    vi.stubGlobal('HTMLElement', FakeHTMLElement);
    vi.stubGlobal('document', { activeElement: body, body });

    expect(resolvePopupEventSource(activeRequest(body, 'chooser'))).toBeUndefined();
  });
});
