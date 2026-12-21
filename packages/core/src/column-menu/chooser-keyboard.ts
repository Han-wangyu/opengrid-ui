import { useLayoutEffect, useRef } from 'react';

interface ChooserTabEvent {
  currentTarget: HTMLElement;
  target: EventTarget;
  shiftKey: boolean;
  preventDefault(): void;
}

function headerEntry(dialog: HTMLElement): HTMLElement | null {
  const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
    '.og-chooser-header button:not([disabled]), .og-chooser-header input:not([disabled])',
  )).filter(control => control.closest('[hidden]') === null);
  return controls.at(-1) ?? dialog.querySelector<HTMLElement>('.og-chooser-close');
}

export function routeChooserTab(event: ChooserTabEvent, rowCount: number): void {
  const dialog = event.currentTarget;
  if (event.shiftKey) {
    const guard = dialog.querySelector<HTMLElement>('.og-chooser-tab-guard');
    if (event.target === guard && rowCount) {
      event.preventDefault();
      dialog.querySelectorAll<HTMLElement>('[role="treeitem"]').item(rowCount - 1)?.focus();
      return;
    }
    const tree = dialog.querySelector('.og-chooser-tree');
    if (event.target instanceof Node && tree?.contains(event.target)) {
      event.preventDefault();
      headerEntry(dialog)?.focus();
    }
    return;
  }
  if (!rowCount) return;
  const entry = headerEntry(dialog);
  if (event.target !== entry) return;
  event.preventDefault();
  dialog.querySelector<HTMLElement>('[role="treeitem"]')?.focus();
}

export function routeChooserTreeKey(event: ChooserTabEvent & { key: string }): void {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]'));
  const current = (event.target as Element).closest('[role="treeitem"]');
  const index = items.findIndex(item => item === current);
  const next = event.key === 'Home' ? items[0]
    : event.key === 'End' ? items.at(-1)
      : items[index + (event.key === 'ArrowDown' ? 1 : -1)];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

export function useChooserRowFocus(rows: readonly unknown[]) {
  const treeRef = useRef<HTMLDivElement | null>(null);
  const indexRef = useRef<number>();

  useLayoutEffect(() => {
    const tree = treeRef.current;
    const index = indexRef.current;
    if (!tree || index === undefined) return;
    const doc = tree.ownerDocument;
    const active = doc.activeElement;
    const disabledInput = active instanceof HTMLInputElement && active.disabled && tree.contains(active);
    if (active && active !== doc.body && !disabledInput) return;
    const item = tree.querySelectorAll<HTMLElement>('[role="treeitem"]').item(index);
    if (item) item.focus();
    else indexRef.current = undefined;
  }, [rows]);

  return {
    treeRef,
    onFocus(event: { target: EventTarget }): void {
      const tree = treeRef.current;
      const target = event.target instanceof Element ? event.target.closest('[role="treeitem"]') : null;
      if (!tree || !(event.target instanceof Node) || !tree.contains(event.target) || !(target instanceof HTMLElement)) {
        indexRef.current = undefined;
        return;
      }
      const items = Array.from(tree.querySelectorAll<HTMLElement>('[role="treeitem"]'));
      if (event.target instanceof HTMLInputElement && event.target !== target) target.focus();
      indexRef.current = items.indexOf(target);
    },
    onBlur(event: { relatedTarget: EventTarget | null; target: EventTarget }): void {
      const target = event.target;
      if (event.relatedTarget !== null || !(target instanceof HTMLElement) || !target.isConnected) return;
      if (target instanceof HTMLInputElement && target.disabled) return;
      indexRef.current = undefined;
    },
  };
}
