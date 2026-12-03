import type { ComputedRow, Dataset, GridColumn } from '@opengrid-ui/core';

export function makeColumns(count: number): GridColumn<ComputedRow>[] {
  return [
    { id: 'sequence', header: 'Row', width: 100, pin: 'left', value: row => row.sequence },
    { id: 'activity', header: 'Activity', columns: Array.from({ length: count - 3 }, (_, index) => {
      const id = `metric-${index}`;
      return { id, header: `Metric ${index + 1}`, width: 120, value: row => row[id] };
    }) },
    { id: 'revenue', header: 'Revenue', width: 112, pin: 'right', sortable: true, value: row => row.revenue },
    { id: 'units', header: 'Units', width: 88, value: row => row.units },
  ];
}

export function makeDataset(length: number, count: number): Dataset {
  const sequence = new Int32Array(length);
  const revenue = new Int32Array(length);
  const units = new Int32Array(length);
  for (let index = 0; index < length; index++) {
    sequence[index] = index + 1;
    revenue[index] = (Math.imul(index + 1, 0x9e3779b1) >>> 7) % 1_000_000;
    units[index] = index % 100;
  }
  const columns: Record<string, Int32Array> = { sequence, revenue, units };
  for (let column = 0; column < count - 3; column++) {
    const values = new Int32Array(length);
    for (let index = 0; index < length; index++) values[index] = (index * (column + 2)) % 997;
    columns[`metric-${column}`] = values;
  }
  return { length, schemaVersion: 1, columns };
}
