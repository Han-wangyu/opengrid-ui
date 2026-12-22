import type { Header, Table } from '@tanstack/table-core';
import type { ColumnBox } from './geometry';

export interface HeaderPath<T> {
  header: Header<T, unknown>;
  columnId: string;
  row: number;
  columnIndex: number;
  parent: HeaderPath<T> | undefined;
  children: HeaderPath<T>[];
}

export interface HeaderIndex<T> {
  paths: ReadonlyMap<string, HeaderPath<T>>;
  groups: ReadonlyMap<string, HeaderPath<T>>;
  roots: HeaderPath<T>[];
  rowCount: number;
}

interface WindowHeader<T> {
  header: Header<T, unknown>;
  columnId: string;
  columnIndex: number;
  first: ColumnBox;
  last: ColumnBox;
}

export function indexHeaders<T>(table: Table<T>, toColumnId: (id: string) => string = id => id): HeaderIndex<T> {
  const paths = new Map<string, HeaderPath<T>>();
  const groups = new Map<string, HeaderPath<T>>();
  const roots: HeaderPath<T>[] = [];
  let columnIndex = 0;
  function add(header: Header<T, unknown>, row: number, parent?: HeaderPath<T>) {
    const columnId = toColumnId(header.column.id);
    const path = { header, columnId, row, columnIndex, parent, children: [] };
    if (parent) parent.children.push(path);
    else roots.push(path);
    if (header.subHeaders.length) {
      if (!header.isPlaceholder) groups.set(columnId, path);
      for (const child of header.subHeaders) add(child, row + 1, path);
    } else {
      paths.set(columnId, path);
      columnIndex++;
    }
  }
  const center = table.getCenterHeaderGroups();
  const panes = [table.getLeftHeaderGroups(), center, table.getRightHeaderGroups()];
  for (const headerGroups of panes) {
    for (const header of headerGroups[0]?.headers ?? []) add(header, 0);
  }
  return { paths, groups, roots, rowCount: center.length };
}

export function headerPathAt<T>(index: HeaderIndex<T>, columnId: string, row = -1): HeaderPath<T> | undefined {
  if (row >= 0) {
    const pending = [...index.roots];
    while (pending.length) {
      const path = pending.pop()!;
      if (path.columnId === columnId && path.row === row) return path;
      pending.push(...path.children);
    }
  }
  const group = index.groups.get(columnId);
  return group?.row === row ? group : index.paths.get(columnId) ?? group;
}

export function headerTabOrder<T>(index: HeaderIndex<T>): HeaderPath<T>[] {
  const all: HeaderPath<T>[] = [];
  const visit = (path: HeaderPath<T>) => {
    all.push(path);
    path.children.forEach(visit);
  };
  index.roots.forEach(visit);
  return all.sort((a, b) => a.row - b.row);
}

export function headerArrowTarget<T>(index: HeaderIndex<T>, columnId: string, key: string, row?: number): HeaderPath<T> | undefined {
  const path = headerPathAt(index, columnId, row);
  if (!path) return;
  if (key === 'ArrowUp') {
    let parent = path.parent;
    while (parent?.header.isPlaceholder) parent = parent.parent;
    return parent;
  }
  if (key === 'ArrowDown') {
    let child = path.children[0];
    while (child?.header.isPlaceholder) child = child.children[0];
    return child;
  }
  const leaves = [...index.paths.values()].sort((a, b) => a.columnIndex - b.columnIndex);
  const siblings = path.children.length ? path.parent?.children ?? index.roots : leaves;
  const at = siblings.indexOf(path);
  const delta = key === 'ArrowRight' ? 1 : -1;
  return siblings[Math.max(0, Math.min(siblings.length - 1, at + delta))];
}

export function windowHeaders<T>(index: HeaderIndex<T>, boxes: readonly ColumnBox[]) {
  const rows = Array.from({ length: index.rowCount }, (): WindowHeader<T>[] => []);
  for (const box of boxes) {
    let path = index.paths.get(box.id);
    while (path) {
      const row = rows[path.row]!;
      const tail = row[row.length - 1];
      if (tail?.header === path.header) tail.last = box;
      else row.push({ header: path.header, columnId: path.columnId, columnIndex: path.columnIndex, first: box, last: box });
      path = path.parent;
    }
  }
  return rows;
}
