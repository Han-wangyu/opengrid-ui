import type { OgChooserParams, OgPopupRequest } from './popup-controller';

export function toNativeMouseEvent(event: unknown): MouseEvent | undefined {
  if (event instanceof MouseEvent) return event;
  const native = event && typeof event === 'object'
    ? (event as { nativeEvent?: unknown }).nativeEvent
    : undefined;
  return native instanceof MouseEvent ? native : undefined;
}

export function resolveChooserParams(apiArg: unknown, seedValue: unknown): OgChooserParams {
  const pick = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return { ...pick(seedValue), ...pick(apiArg) } as OgChooserParams;
}

export function resolvePopupRestoreTarget(
  activeRequest: OgPopupRequest | null | undefined,
): HTMLElement | undefined {
  if (activeRequest?.restoreTarget) return activeRequest.restoreTarget;
  if (typeof document === 'undefined' || typeof HTMLElement === 'undefined') return undefined;
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : undefined;
}

export function headerSelector(id: string): string {
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/\\/g, '\\\\');
  return `[data-og-col-id="${escaped}"]`;
}
