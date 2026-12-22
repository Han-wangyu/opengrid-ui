import type { FocusEvent, KeyboardEvent } from 'react';
import type { HeaderIndex, HeaderPath } from '../engine/header-window';
import { headerArrowTarget, headerPathAt, headerTabOrder } from '../engine/header-window';
import { ROW_NUMBER_COLUMN_ID } from './row-number';

type Area = 'top' | 'body' | 'bottom';
interface Nav { area: Area; row: number; id: string }
interface Position { headers: unknown; at: number; node: HTMLElement }
interface Previous { nav: Nav; node: HTMLElement }

const cellSelector = '[role="gridcell"],[role="rowheader"]';
const pending = new WeakMap<HTMLElement, number>();
const pendingCell = new WeakMap<HTMLElement, Nav>();
const positions = new WeakMap<HTMLElement, Position>();
const previous = new WeakMap<HTMLElement, Previous>();

function cancel(root: HTMLElement): void {
  pending.set(root, (pending.get(root) ?? 0) + 1);
  pendingCell.delete(root);
}

export function basicFocus(node: HTMLElement): void {
  const root = node.closest<HTMLElement>('.og-grid');
  if (!root) return;
  cancel(root);
  positions.delete(root);
  const nav = cellNav(node);
  if (nav) previous.set(root, { nav, node });
}

export function basicPointerDown(root: HTMLElement): void {
  cancel(root);
  positions.delete(root);
}

export function basicBlur(event: FocusEvent<HTMLElement>): void {
  const root = event.currentTarget;
  const next = event.relatedTarget as HTMLElement | null;
  if (event.target.isConnected && (!root.contains(next) || next?.closest('[role="columnheader"],button'))) {
    cancel(root);
    previous.delete(root);
  }
}

function cellNav(node: HTMLElement): Nav | undefined {
  const pinned = node.closest<HTMLElement>('[data-og-pinned-row]');
  if (pinned) {
    const area = pinned.dataset.ogPinnedRow as Area;
    const row = Number(pinned.dataset.ogPinnedRowIndex);
    return Number.isInteger(row) ? { area, row, id: node.dataset.ogColId ?? '' } : undefined;
  }
  const row = Number(node.closest('.og-row')?.getAttribute('data-og-row-index'));
  return Number.isInteger(row) ? { area: 'body', row, id: node.dataset.ogColId ?? '' } : undefined;
}

function focusMounted(
  root: HTMLElement, find: () => HTMLElement | undefined, reveal: () => void,
  done?: (node: HTMLElement) => void,
): void {
  const token = (pending.get(root) ?? 0) + 1;
  pending.set(root, token);
  reveal();
  let attempts = 0;
  const attempt = () => {
    if (pending.get(root) !== token) return;
    const active = root.ownerDocument.activeElement;
    if (active?.closest?.('[role="menu"],[role="dialog"]')) return;
    const node = find();
    if (node) {
      node.focus({ preventScroll: true });
      done?.(node);
    } else if (attempts++ < 8) setTimeout(attempt, 16);
  };
  attempt();
}

function findHeader<T>(root: HTMLElement, next: HeaderPath<T>): HTMLElement | undefined {
  return Array.from(root.querySelectorAll<HTMLElement>('[role="columnheader"]')).find(node =>
    node.dataset.ogColId === next.columnId
    && node.parentElement?.getAttribute('aria-rowindex') === String(next.row + 1));
}

function findCell(root: HTMLElement, nav: Nav): HTMLElement | undefined {
  return Array.from(root.querySelectorAll<HTMLElement>(cellSelector)).find(node => {
    if (node.dataset.ogColId !== nav.id) return false;
    if (nav.area === 'body') return node.closest('.og-row')?.getAttribute('data-og-row-index') === String(nav.row);
    const row = node.closest<HTMLElement>('[data-og-pinned-row]');
    return row?.dataset.ogPinnedRow === nav.area
      && row.dataset.ogPinnedRowIndex === String(nav.row);
  });
}

function focusHeader<T>(
  root: HTMLElement, headers: HeaderIndex<T>, next: HeaderPath<T>,
  revealColumn: (id: string) => void, revealRow: (row: number) => void, at?: number,
): void {
  let target = next;
  while (target.header.isPlaceholder && target.children[0]) target = target.children[0]!;
  let leaf = target;
  while (leaf.children.length) leaf = leaf.children[0]!;
  previous.delete(root);
  pendingCell.delete(root);
  focusMounted(root, () => findHeader(root, target), () => revealColumn(leaf.columnId), node => {
    if (at !== undefined) positions.set(root, { headers, at, node });
  });
}

function focusCell(
  root: HTMLElement, nav: Nav, revealColumn: (id: string) => void,
  revealRow: (row: number) => void,
): void {
  if (!nav.id) return;
  pendingCell.set(root, nav);
  focusMounted(root, () => findCell(root, nav), () => {
    if (nav.area === 'body') revealRow(nav.row);
    revealColumn(nav.id);
  }, node => {
    pendingCell.delete(root);
    previous.set(root, { nav, node });
  });
}

export function basicRowsChanged<T>(
  scroller: HTMLElement, headers: HeaderIndex<T>, rowCount: number,
  revealColumn: (id: string) => void, revealRow: (row: number) => void, topRows = 0, bottomRows = 0,
): void {
  const root = scroller.closest<HTMLElement>('.og-grid')!;
  const pendingNav = pendingCell.get(root);
  const last = previous.get(root);
  const nav = pendingNav ?? last?.nav;
  if (!nav || (!pendingNav && last?.node.isConnected)) return;
  if (nav.area !== 'body') {
    const count = nav.area === 'top' ? topRows : bottomRows;
    if (nav.row < count) focusCell(root, nav, revealColumn, revealRow);
  } else if (rowCount > 0 || topRows > 0) {
    const next: Nav = rowCount > 0
      ? { ...nav, row: Math.min(nav.row, rowCount - 1) }
      : { area: 'top', row: topRows - 1, id: nav.id };
    focusCell(root, next, revealColumn, revealRow);
  } else {
    const path = headers.paths.get(nav.id);
    if (path) focusHeader(root, headers, path, revealColumn, revealRow);
  }
}

function leave(root: HTMLElement, forward: boolean): boolean {
  const guards = root.querySelectorAll<HTMLElement>('[data-og-basic-guard]');
  const anchor = forward ? guards[guards.length - 1] : guards[0];
  if (!anchor) return false;
  const doc = root.ownerDocument;
  const focusable = 'a[href],button,input,select,textarea,[tabindex]';
  const nodes = Array.from(doc.querySelectorAll<HTMLElement>(focusable))
    .filter(node => node.tabIndex === 0);
  const at = nodes.indexOf(anchor);
  const step = forward ? 1 : -1;
  for (let index = at + step; nodes[index]; index += step) {
    const outside = nodes[index]!;
    outside.focus();
    if (doc.activeElement === outside) return true;
  }
  return false;
}

export function basicKeyDown<T>(
  event: KeyboardEvent<HTMLElement>, headers: HeaderIndex<T>, rowCount: number,
  revealColumn: (id: string) => void, revealRow: (row: number) => void,
  topRows = 0, bottomRows = 0,
): void {
  const root = event.currentTarget;
  cancel(root);
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const target = event.target as HTMLElement;
  const header = target.closest<HTMLElement>('[role="columnheader"]');
  const cell = target.closest<HTMLElement>(cellSelector);
  if (target !== header && target !== cell) return;
  const id = target.dataset.ogColId;
  if (!id) return;
  const headerRow = Number(header?.parentElement?.getAttribute('aria-rowindex')) - 1;
  const path = headerPathAt(headers, id, headerRow);
  if (!path) return;
  const order = headerTabOrder(headers);
  const stored = positions.get(root);
  const logicalAt = stored?.headers === headers && stored.node === target
    && order[stored.at]?.columnId === id ? stored.at : -1;
  const at = logicalAt >= 0 ? logicalAt : order.indexOf(path);
  const leaves = [...headers.paths.values()]
    .sort((a, b) => a.columnIndex - b.columnIndex).map(item => item.columnId);
  const counts: Record<Area, number> = { top: topRows, body: rowCount, bottom: bottomRows };
  const areas: Area[] = ['top', 'body', 'bottom'];
  const firstRow = (): Nav | undefined => {
    const area = areas.find(item => counts[item] > 0);
    return area ? { area, row: 0, id } : undefined;
  };
  const adjacentRow = (nav: Nav, direction: number): Nav | undefined => {
    const index = areas.indexOf(nav.area);
    if (direction > 0 && nav.row + 1 < counts[nav.area]) return { ...nav, row: nav.row + 1 };
    if (direction < 0 && nav.row > 0) return { ...nav, row: nav.row - 1 };
    const range = direction > 0 ? areas.slice(index + 1) : areas.slice(0, index).reverse();
    for (const area of range) if (counts[area] > 0) return { ...nav, area, row: direction > 0 ? 0 : counts[area] - 1 };
  };
  const moveHeader = (next: HeaderPath<T> | undefined, index?: number) => {
    if (next) focusHeader(root, headers, next, revealColumn, revealRow, index);
  };
  const moveCell = (nav: Nav) => focusCell(root, nav, revealColumn, revealRow);

  if (event.key === 'Tab') {
    if (header) {
      if (event.shiftKey && at > 0) {
        event.preventDefault();
        moveHeader(order[at - 1], at - 1);
      } else if (!event.shiftKey && at >= 0 && at < order.length - 1) {
        event.preventDefault();
        moveHeader(order[at + 1], at + 1);
      } else if (!event.shiftKey && at === order.length - 1 && firstRow()) {
        event.preventDefault();
        moveCell({ ...firstRow()!, id: leaves[0]! });
      } else {
        event.preventDefault();
        if (!leave(root, !event.shiftKey)) target.blur();
      }
      return;
    }
    const nav = cellNav(target);
    if (!nav) return;
    const columnAt = leaves.indexOf(id);
    const nextId = leaves[columnAt + (event.shiftKey ? -1 : 1)];
    if (nextId) {
      event.preventDefault();
      moveCell({ ...nav, id: nextId });
      return;
    }
    const nextRow = adjacentRow(nav, event.shiftKey ? -1 : 1);
    if (nextRow) {
      event.preventDefault();
      moveCell({ ...nextRow, id: event.shiftKey ? leaves[leaves.length - 1]! : leaves[0]! });
    } else if (event.shiftKey && order.length) {
      event.preventDefault();
      moveHeader(order[order.length - 1], order.length - 1);
    } else {
      event.preventDefault();
      if (!leave(root, !event.shiftKey)) target.blur();
    }
    return;
  }

  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  if (header) {
    const start = logicalAt >= 0 ? order[logicalAt]! : path;
    if (event.key === 'ArrowDown' && (!start.children.length || start.header.isPlaceholder)) {
      const next = firstRow();
      if (next) {
        positions.delete(root);
        moveCell(next);
      }
    } else {
      const target = headerArrowTarget(headers, id, event.key, start.row);
      const next = target?.columnId === ROW_NUMBER_COLUMN_ID && id !== ROW_NUMBER_COLUMN_ID ? start : target;
      moveHeader(next, next ? order.indexOf(next) : undefined);
    }
    return;
  }
  const nav = cellNav(target);
  if (!nav) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const columnAt = leaves.indexOf(id);
    const next = leaves[Math.max(0, Math.min(leaves.length - 1,
      columnAt + (event.key === 'ArrowRight' ? 1 : -1)))];
    if (next) moveCell({ ...nav, id: next });
  } else if (event.key === 'ArrowDown') {
    const next = adjacentRow(nav, 1);
    if (next) moveCell(next);
  } else {
    const next = adjacentRow(nav, -1);
    if (next) moveCell(next);
    else moveHeader(path);
  }
}

export function basicGuard<T>(
  side: 'top' | 'bottom', headers: HeaderIndex<T>, rowCount: number,
  topRows: number, bottomRows: number,
  revealColumn: (id: string) => void, revealRow: (row: number) => void,
) {
  return {
    tabIndex: headers.paths.size ? 0 : -1,
    style: { position: 'absolute' as const, width: 1, height: 1, overflow: 'hidden', clip: 'rect(0, 0, 0, 0)' },
    'data-og-basic-guard': side,
    onFocus: (event: FocusEvent<HTMLElement>) => {
      const root = event.currentTarget.closest<HTMLElement>('.og-grid');
      if (!root) return;
      cancel(root);
      const order = headerTabOrder(headers);
      if (side === 'top') {
        if (order[0]) focusHeader(root, headers, order[0], revealColumn, revealRow, 0);
        else if (topRows) focusCell(root, { area: 'top', row: 0, id: [...headers.paths.keys()][0]! }, revealColumn, revealRow);
        else if (rowCount) focusCell(root, { area: 'body', row: 0, id: [...headers.paths.keys()][0]! }, revealColumn, revealRow);
        return;
      }
      if (bottomRows) focusCell(root, { area: 'bottom', row: bottomRows - 1, id: [...headers.paths.keys()].at(-1)! }, revealColumn, revealRow);
      else if (rowCount) focusCell(root, { area: 'body', row: rowCount - 1, id: [...headers.paths.keys()].at(-1)! }, revealColumn, revealRow);
      else if (topRows) focusCell(root, { area: 'top', row: topRows - 1, id: [...headers.paths.keys()].at(-1)! }, revealColumn, revealRow);
      else if (order.length) focusHeader(root, headers, order[order.length - 1]!, revealColumn, revealRow, order.length - 1);
    },
  };
}
