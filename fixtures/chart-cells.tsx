import React from 'react';
import { Grid } from '@opengrid-ui/core';
import type { GridColumn } from '@opengrid-ui/core';
import { Sparkline, conditionalStyle } from '@opengrid-ui/plugin-charts';

const rows = [
  { label: 'Loss', change: -40 },
  { label: 'Flat', change: 0 },
  { label: 'Gain', change: 60 },
  { label: 'Missing', change: null },
];
const series = [4, null, -4, null, 0];
const seriesColor = '#244d9c';
const columns: GridColumn<typeof rows[number]>[] = [
  { id: 'label', header: 'Account', value: row => row.label },
  { id: 'change', header: 'Change', width: 160, value: row => (
    <div style={{ width: '100%', padding: '2px 5px',
      ...conditionalStyle(row.change, { kind: 'bar', min: -80, max: 120, color: '#236e59', negativeColor: '#a43143' }),
      backgroundColor: 'white', color: '#102a34',
    }}>{row.change ?? '—'}</div>
  ) },
  { id: 'line', header: 'Line', value: () => <Sparkline label="Line history" color={seriesColor} values={series} /> },
  { id: 'area', header: 'Area', value: () => <Sparkline label="Area history" kind="area" color={seriesColor} values={[4, null, -4, 0, 2]} /> },
  { id: 'bar', header: 'Bar', value: () => <Sparkline label="Bar history" kind="bar" color={seriesColor} values={series} /> },
];

export function ChartCellsFixture() {
  return <Grid label="Account charts" rows={rows} columns={columns} getRowId={row => row.label} height={210} />;
}
