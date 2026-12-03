# Charts from a selection

Add `chartMenuItem` from `@opengrid-ui/plugin-charts` to `spreadsheet.contextMenu`. Open the menu on a selected cell with a right-click or Shift+F10. The item reads the selected rectangle containing that cell and sends categories and numeric series to the host.

```tsx
import { chartMenuItem } from '@opengrid-ui/plugin-charts';

const contextMenu = [
  chartMenuItem({
    label: 'Chart selection',
    categoryColumn: 'month',
    columns: { month: 'Month', revenue: 'Revenue' },
    onChart: setChartData,
  }),
];
```

The category column is identified by its column ID and can appear anywhere in the rectangle. When it is absent, one-based row numbers provide the categories. Non-numeric cells become gaps, and columns without numbers are omitted. The chart represents the data available at invocation, including acknowledged edits and rows outside the rendered viewport.

Host components can consume `ChartRange` directly or call `attachChart(container, adapter, data)` and use the returned cleanup function when the chart changes or unmounts.
