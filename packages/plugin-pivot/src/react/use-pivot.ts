import { useEffect, useRef, useState } from 'react';
import type { CellValue } from '@opengrid-ui/core/engine';
import { equalFilters } from '../engine/filters';
import type { PivotOptions, PivotReport } from '../engine/pivot';
import { createPivotSession } from '../worker/pivot-session';
import type { PivotBackend, PivotSessionLayout, PivotSessionOptions } from '../worker/pivot-protocol';

const none: readonly string[] = [];
function equalFields(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((key, index) => key === right[index]);
}

function equalLayout<T>(left: PivotSessionLayout<T>, right: PivotSessionLayout<T>) {
  return left.maxPivotColumns === right.maxPivotColumns && equalFilters(left.filter, right.filter) && equalFields(left.rowFields, right.rowFields)
    && equalFields(left.columnFields ?? none, right.columnFields ?? none) && left.measures.length === right.measures.length
    && left.measures.every((measure, index) => {
      const other = right.measures[index]!;
      return measure.columnId === other.columnId && measure.aggregate === other.aggregate
        && measure.id === other.id && measure.label === other.label;
    });
}

function readField(row: unknown, id: string): CellValue {
  if (row === null || typeof row !== 'object') return null;
  const value = (row as Record<string, unknown>)[id];
  return typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' ? value : null;
}

export function usePivot<T>(
  rows: readonly T[],
  { value = readField, acceleration = 'auto', ...layout }: PivotSessionLayout<T> & PivotSessionOptions & { value?: PivotOptions<T>['value'] },
) {
  const layoutRef = useRef(layout);
  if (!equalLayout(layoutRef.current, layout)) layoutRef.current = layout;
  const snapshot = layoutRef.current;
  const active = useRef<ReturnType<typeof createPivotSession<T>> | undefined>(undefined);
  const [state, setState] = useState<{ report: PivotReport; backend: PivotBackend; pending: boolean; error?: unknown }>(
    { report: { rows: [], columns: [] }, backend: 'js', pending: true },
  );

  useEffect(() => {
    const session = createPivotSession(rows, value, { acceleration });
    active.current = session;
    return () => session.dispose();
  }, [rows, value, acceleration]);

  useEffect(() => {
    const session = active.current!;
    let live = true;
    setState(previous => previous.pending ? previous : { report: previous.report, backend: previous.backend, pending: true });
    void session.run(snapshot).then(report => {
      if (live) setState({ report, backend: session.backend, pending: false });
    }, error => {
      if (live) setState(previous => ({ ...previous, pending: false, error }));
    });
    return () => { live = false; };
  }, [rows, value, acceleration, snapshot]);
  return state;
}
