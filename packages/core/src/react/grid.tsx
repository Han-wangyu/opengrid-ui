import React from 'react';
import type { Key, ReactNode } from 'react';

export interface GridColumn<T> {
  id: string;
  header: ReactNode;
  value(row: T): ReactNode;
  width?: number;
}

export interface GridProps<T> {
  rows: readonly T[];
  columns: readonly GridColumn<T>[];
  getRowId(row: T): Key;
  label?: string;
}

export function Grid<T>({ rows, columns, getRowId, label }: GridProps<T>) {
  return (
    <div className="og-grid" role="grid" aria-label={label} aria-rowcount={rows.length + 1} aria-colcount={columns.length}>
      <div role="row">
        {columns.map(column => (
          <div key={column.id} role="columnheader" data-og-col-id={column.id} style={{ width: column.width ?? 160 }}>
            {column.header}
          </div>
        ))}
      </div>
      {rows.map((row, index) => (
        <div key={getRowId(row)} role="row" data-og-row-index={index}>
          {columns.map(column => (
            <div key={column.id} role="gridcell" data-og-col-id={column.id} style={{ width: column.width ?? 160 }}>
              {column.value(row)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
