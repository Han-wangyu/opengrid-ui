import React, { useMemo, useState } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { CellValue } from '@opengrid-ui/core';
import { usePivot } from '@opengrid-ui/plugin-pivot';
import type { PivotMeasure, PivotSessionLayout } from '@opengrid-ui/plugin-pivot';

const regions = Array.from({ length: 32 }, (_, slot) => `R${slot}`);
const periods = Array.from({ length: 8 }, (_, slot) => `Q${slot}`);
const measures: PivotMeasure[] = (['sum', 'avg', 'min', 'max', 'count'] as const).map(aggregate => ({ columnId: 'amount', aggregate }));
const layouts: Record<'region' | 'period', PivotSessionLayout<number>> = {
  region: { rowFields: ['region'], columnFields: ['period'], measures },
  period: { rowFields: ['period'], columnFields: ['region'], measures },
};
const value = (slot: number, id: string): CellValue => {
  if (id === 'region') return regions[slot % regions.length]!;
  if (id === 'period') return periods[Math.floor(slot / regions.length) % periods.length]!;
  return (slot * 13 % 4093) / 8;
};

function PivotReport({ rows, axis, acceleration }: { rows: readonly number[]; axis: 'region' | 'period'; acceleration: 'auto' | 'js' }) {
  const { report, pending, error, backend } = usePivot(rows, { ...layouts[axis], value, acceleration });
  const resolvedAxis = report.rows[0]?.dimensions[0] === 'R0' ? 'region' : report.rows.length ? 'period' : undefined;
  const checkpoint = useMemo(() => report.rows.length ? JSON.stringify(report) : '', [report]);
  return <div aria-busy={pending}>
    {error !== undefined && <p role="alert">{String(error)}</p>}
    <output hidden data-pivot-axis={resolvedAxis} data-pivot-backend={backend}>{checkpoint}</output>
    <Grid rows={report.rows} label="Native pivot report" getRowId={row => row.id} height={230} columns={[
      { id: 'group', header: 'Group', value: row => row.dimensions.join(' / ') },
      ...report.columns.map(column => ({
        id: column.id, header: `${column.dimensions.join(' / ')} ${column.measure.aggregate}`,
        value: (row: typeof report.rows[number]) => row.values[column.id],
      })),
    ]} />
  </div>;
}

export function NativePivotFixture({ volume, acceleration }: { volume: number; acceleration: 'auto' | 'js' }) {
  const rows = useMemo(() => Array.from({ length: volume }, (_, index) => index), [volume]);
  const [axis, setAxis] = useState<'region' | 'period'>();
  return <>
    <button type="button" data-build-pivot="" disabled={axis !== undefined} onClick={() => setAxis('region')}>Build pivot</button>
    <button type="button" data-transpose-pivot="" disabled={axis === undefined} onClick={() => setAxis(axis === 'region' ? 'period' : 'region')}>Transpose pivot</button>
    {axis && <PivotReport rows={rows} axis={axis} acceleration={acceleration} />}
  </>;
}
