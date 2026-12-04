import React from 'react';
import { Grid } from '@opengrid-ui/core';
import type { GridColumn } from '@opengrid-ui/core';

const columns: GridColumn<number>[] = [
  { id: 'first', header: 'First', pin: 'left', width: 100, value: row => row },
  ...Array.from({ length: 100 }, (_, group) => ({
    id: `group-${group}`, header: `Group ${group}`,
    columns: Array.from({ length: 20 }, (_, leaf) => {
      const field = group * 20 + leaf;
      return { id: `field-${field}`, header: `Field ${field}`, width: 100, value: (row: number) => row + field };
    }),
  })),
  { id: 'last', header: 'Last', pin: 'right', width: 100, value: row => row },
];
const rows = Array.from({ length: 35 }, (_, row) => row);

export function WideColumnsFixture() {
  return <Grid columns={columns} rows={rows} getRowId={row => row} label="Wide grid" height={320} style={{ width: 720 }} />;
}
