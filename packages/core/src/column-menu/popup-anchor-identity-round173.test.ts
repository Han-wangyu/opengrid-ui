import { describe, expect, it, vi } from 'vitest';
import { findLiveColumnHeader, isOwnHeaderButton } from './popup-anchor-identity';

function headerNode(connected = true) {
  return { isConnected: connected } as HTMLElement;
}

describe('round173 popup anchor identity', () => {
  it('matches the replacement header button after the original anchor disconnects', () => {
    const button = {};
    const replacement = {
      ...headerNode(),
      contains: (node: Node | null) => node === button,
    } as unknown as HTMLElement;
    const root = {
      isConnected: true,
      matches: () => false,
      querySelector: () => replacement,
    } as unknown as HTMLElement;
    const anchor = {
      isConnected: false,
      contains: () => false,
    } as unknown as HTMLElement;
    const target = { closest: () => button } as unknown as Element;

    expect(isOwnHeaderButton(anchor, [root], 'c2', target)).toBe(true);
    expect(findLiveColumnHeader([root], 'c2')).toBe(replacement);
  });

  it('does not treat a button outside the replacement header as own', () => {
    const replacement = {
      ...headerNode(),
      contains: () => false,
    } as unknown as HTMLElement;
    const root = {
      isConnected: true,
      matches: () => false,
      querySelector: () => replacement,
    } as unknown as HTMLElement;
    const anchor = {
      isConnected: false,
      contains: () => false,
    } as unknown as HTMLElement;
    const target = { closest: () => ({}) } as unknown as Element;

    expect(isOwnHeaderButton(anchor, [root], 'c2', target)).toBe(false);
  });

  it('keeps direct anchor ownership and skips disconnected surfaces', () => {
    const button = {};
    const anchor = { contains: (node: Node | null) => node === button } as HTMLElement;
    const target = { closest: () => button } as unknown as Element;
    const querySelector = vi.fn();
    const detached = { isConnected: false, querySelector } as unknown as HTMLElement;

    expect(isOwnHeaderButton(anchor, [detached], 'c2', target)).toBe(true);
    expect(findLiveColumnHeader([detached], 'c2')).toBeUndefined();
    expect(querySelector).not.toHaveBeenCalled();
    expect(findLiveColumnHeader([detached], null)).toBeUndefined();
    expect(findLiveColumnHeader([detached], undefined)).toBeUndefined();
  });

  it('resolves the valid empty-string column id', () => {
    const replacement = headerNode();
    const querySelector = vi.fn(() => replacement);
    const root = {
      isConnected: true,
      matches: () => false,
      querySelector,
    } as unknown as HTMLElement;

    expect(findLiveColumnHeader([root], '')).toBe(replacement);
    expect(querySelector).toHaveBeenCalledWith('[data-og-col-id=""][role="columnheader"]');
  });
});
