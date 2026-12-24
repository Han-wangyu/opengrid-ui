import { headerSelector } from './popup-open-utils';

export function findLiveColumnHeader(
  surfaces: readonly HTMLElement[],
  columnId: string | null | undefined,
): HTMLElement | undefined {
  if (columnId == null) return undefined;
  const selector = `${headerSelector(columnId)}[role="columnheader"]`;
  for (const surface of surfaces) {
    if (!surface.isConnected) continue;
    if (surface.matches(selector)) return surface;
    const header = surface.querySelector<HTMLElement>(selector);
    if (header?.isConnected) return header;
  }
  return undefined;
}

export function isOwnHeaderButton(
  anchor: HTMLElement,
  surfaces: readonly HTMLElement[],
  columnId: string,
  target: EventTarget | null,
): boolean {
  const element = target as Element | null;
  const button = typeof element?.closest === 'function'
    ? element.closest('.og-header-menu-button')
    : null;
  if (!button) return false;
  if (anchor.contains(button)) return true;
  return !anchor.isConnected
    && findLiveColumnHeader(surfaces, columnId)?.contains(button) === true;
}
