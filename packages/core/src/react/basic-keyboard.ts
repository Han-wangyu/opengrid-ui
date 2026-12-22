import type { KeyboardEvent } from 'react';
import type { HeaderIndex, HeaderPath } from '../engine/header-window';
import { headerArrowTarget, headerPathAt, headerTabOrder } from '../engine/header-window';

type FindNode = () => HTMLElement | undefined;
const tabStops = new WeakMap<HTMLElement, number>();

export function basicFocus(node: HTMLElement): void {
  const root = node.closest<HTMLElement>('.og-grid');
  if (root) tabStops.delete(root);
  root?.querySelectorAll<HTMLElement>(
    '[role="columnheader"][tabindex="0"],[role="gridcell"][tabindex="0"]',
  ).forEach(other => { if (other !== node) other.tabIndex = -1; });
  node.tabIndex = 0;
}

function focusMounted(find: FindNode, reveal: () => void, done?: () => void): void {
  reveal();
  let attempts = 0;
  const attempt = () => {
    const node = find();
    if (node) {
      basicFocus(node);
      node.focus({ preventScroll: true });
      done?.();
    } else if (attempts++ < 8) setTimeout(attempt, 16);
  };
  attempt();
}

export function basicKeyDown<T>(
  event: KeyboardEvent<HTMLElement>,
  headers: HeaderIndex<T>,
  rowCount: number,
  revealColumn: (id: string) => void,
  revealRow: (row: number) => void,
): void {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const target = event.target as HTMLElement;
  const header = target.closest('[role="columnheader"]');
  const cell = target.closest('[role="gridcell"]');
  if (target !== header && target !== cell) return;
  const id = target.dataset.ogColId;
  if (!id) return;
  const headerRow = Number(header?.parentElement?.getAttribute('aria-rowindex')) - 1;
  const path = headerPathAt(headers, id, headerRow);
  if (!path) return;
  const key = event.key;
  const root = event.currentTarget;
  const findHeader = (next: HeaderPath<T>): FindNode => () => Array.from(
    root.querySelectorAll<HTMLElement>('[role="columnheader"]'),
  ).find(node => node.dataset.ogColId === next.columnId
    && node.parentElement?.getAttribute('aria-rowindex') === String(next.row + 1));
  const findBody = (row: number, columnId: string): FindNode => () => Array.from(
    root.querySelectorAll<HTMLElement>('[role="gridcell"]'),
  ).find(node => node.dataset.ogColId === columnId
    && node.closest('.og-row')?.getAttribute('data-og-row-index') === String(row));
  const focusHeader = (next: HeaderPath<T>, done?: () => void) => {
    let focus = next;
    while (focus.header.isPlaceholder && focus.children[0]) focus = focus.children[0]!;
    let leaf = focus;
    while (leaf.children.length) leaf = leaf.children[0]!;
    focusMounted(findHeader(focus), () => revealColumn(leaf.columnId), done);
  };
  const focusBody = (row: number, columnId: string) => {
    focusMounted(findBody(row, columnId), () => {
      revealRow(row);
      revealColumn(columnId);
    });
  };
  const leaves = [...headers.paths.values()]
    .sort((a, b) => a.columnIndex - b.columnIndex).map(item => item.columnId);

  if (key === 'Tab') {
    const order = headerTabOrder(headers);
    if (header) {
      const stored = tabStops.get(root);
      const at = stored !== undefined && order[stored]?.columnId === id ? stored : order.indexOf(path);
      const move = (next: number) => {
        focusHeader(order[next]!, () => tabStops.set(root, next));
      };
      if (event.shiftKey) {
        if (at <= 0) return;
        event.preventDefault();
        move(at - 1);
      } else if (at < order.length - 1) {
        event.preventDefault();
        move(at + 1);
      } else if (rowCount) {
        event.preventDefault();
        tabStops.delete(root);
        focusBody(0, leaves[0]!);
      }
      return;
    }
    const rowText = target.closest('.og-row')?.getAttribute('data-og-row-index');
    const row = Number(rowText);
    if (rowText === null || !Number.isInteger(row)) return;
    const at = leaves.indexOf(id);
    if (event.shiftKey) {
      event.preventDefault();
      if (at > 0) focusBody(row, leaves[at - 1]!);
      else if (row > 0) focusBody(row - 1, leaves[leaves.length - 1]!);
      else {
        focusHeader(order[order.length - 1]!);
        tabStops.set(root, order.length - 1);
      }
    } else if (at < leaves.length - 1) {
      event.preventDefault();
      focusBody(row, leaves[at + 1]!);
    } else if (row < rowCount - 1) {
      event.preventDefault();
      focusBody(row + 1, leaves[0]!);
    }
    return;
  }

  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
  let row = 0;
  if (cell) {
    const rowText = target.closest('.og-row')?.getAttribute('data-og-row-index');
    const parsed = Number(rowText);
    if (rowText === null || !Number.isInteger(parsed)) return;
    row = parsed;
  }
  event.preventDefault();
  event.stopPropagation();
  tabStops.delete(root);
  if (header) {
    if (key === 'ArrowDown' && !path.children.length) focusBody(0, id);
    else {
      const next = headerArrowTarget(headers, id, key, headerRow);
      if (next) focusHeader(next);
    }
    return;
  }
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const at = leaves.indexOf(id);
    const next = leaves[Math.max(0, Math.min(leaves.length - 1,
      at + (key === 'ArrowRight' ? 1 : -1)))];
    if (next) focusBody(row, next);
  } else if (key === 'ArrowUp' && row === 0) focusHeader(path);
  else {
    const next = row + (key === 'ArrowDown' ? 1 : -1);
    if (next >= 0 && next < rowCount) focusBody(next, id);
  }
}
