import { createElement, isValidElement, type ReactNode } from 'react';
import type { GridColumn } from '@opengrid-ui/core';
import type { CompatRow } from '../row';
import type { FindEngine } from './find-engine';
import type { CompatFindNode } from './find-types';

// Port of upstream _toString for the renderer path. Callers pass the
// isStringifiable-narrowed set, so every value is non-nullish here.
function toDisplayString(value: string | number | boolean | bigint | object): string {
  return value.toString().toString();
}

// v37 only installs FindCellRenderer on plain values it can split; user
// cellRenderer output (React elements, arrays) stays opaque, and nullish cells
// have nothing to render. BigInts and custom-toString objects are stringifiable
// and therefore highlightable even though they are not JSON primitives.
function isStringifiable(value: unknown): value is string | number | boolean | bigint | object {
  if (value === null || value === undefined) return false;
  const type = typeof value;
  if (type === 'string' || type === 'number' || type === 'boolean' || type === 'bigint') return true;
  if (type !== 'object') return false;
  return !Array.isArray(value) && !isValidElement(value);
}

// Port of FindCellRenderer.refresh: the ORIGINAL-cased display string is split
// on the match indices and reassembled as mark elements. Upstream only mounts
// the renderer when findSvc.isMatch(node, column) is true, so non-matching
// cells stay unwrapped. Bare booleans and objects must still be stringified:
// React hides booleans and rejects most objects as children.
function renderFindCell(
  engine: FindEngine,
  node: CompatFindNode | null,
  colId: string,
  original: unknown,
): ReactNode {
  if (!isStringifiable(original)) return original as ReactNode;
  const displayValue = toDisplayString(original);
  if (!node || !engine.A) return displayValue;
  const column = engine.k(colId);
  if (!engine.t({ node, column })) return displayValue;
  const parts = engine.P({
    value: displayValue,
    node,
    column,
  });
  let hasActiveMatch = false;
  const children = parts.map((part, index) => {
    if (!part.match) return part.value;
    if (part.activeMatch) hasActiveMatch = true;
    return createElement(
      'mark',
      {
        key: index,
        className: part.activeMatch ? 'og-find-match og-find-active-match' : 'og-find-match',
        ...(part.activeMatch ? { 'aria-current': 'true' } : {}),
      },
      part.value,
    );
  });
  return createElement(
    'span',
    {
      className: hasActiveMatch ? 'og-find-cell og-find-cell-active-match' : 'og-find-cell',
    },
    children,
  );
}

// Wraps each leaf column's value function so rendered cells flow through the
// find renderer while group structure, ids and every other option stay intact.
export function withFindHighlight(
  columns: GridColumn<CompatRow>[],
  engine: FindEngine,
): GridColumn<CompatRow>[] {
  return columns.map((column) => {
    if (column.columns) {
      return { ...column, columns: withFindHighlight([...column.columns], engine) };
    }
    if (!column.value) return column;
    const base = column.value;
    const colId = column.id;
    return {
      ...column,
      value: (row: CompatRow, index: number, rowId) => {
        const original = base(row, index, rowId);
        return renderFindCell(engine, engine.R(row), colId, original);
      },
    };
  });
}
