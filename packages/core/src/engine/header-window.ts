import type { Header, Table } from '@tanstack/table-core';
import type { ColumnBox } from './geometry';

interface HeaderPath<T> {
  header: Header<T, unknown>;
  columnId: string;
  row: number;
  columnIndex: number;
  parent: HeaderPath<T> | undefined;
}

export interface HeaderIndex<T> {
  paths: ReadonlyMap<string, HeaderPath<T>>;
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
  let columnIndex = 0;
  function add(header: Header<T, unknown>, row: number, parent?: HeaderPath<T>) {
    const columnId = toColumnId(header.column.id);
    const path = { header, columnId, row, columnIndex, parent };
    if (header.subHeaders.length) {
      for (const child of header.subHeaders) add(child, row + 1, path);
    } else {
      paths.set(columnId, path);
      columnIndex++;
    }
  }
  const center = table.getCenterHeaderGroups();
  const panes = [table.getLeftHeaderGroups(), center, table.getRightHeaderGroups()];
  for (const groups of panes) {
    for (const header of groups[0]?.headers ?? []) add(header, 0);
  }
  return { paths, rowCount: center.length };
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
