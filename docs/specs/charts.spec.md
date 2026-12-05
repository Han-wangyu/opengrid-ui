# Inline charts and conditional formatting

## Sparklines

Render `Sparkline` in a grid cell with `kind` set to `line`, `area`, or `bar`. Supply a `label` that describes the series. Null and non-finite values leave gaps. A single finite value between gaps still appears in line and area sparklines. Bar sparklines use one zero baseline and draw no bar for zero. [SVG stroke caps](https://www.w3.org/TR/SVG/latest/painting.html#LineCaps)

## Data bars

Use `conditionalStyle` with `kind: 'bar'` and a shared numeric range across the cells you want to compare. For a range containing negatives, each bar begins at the same zero position. Negative values extend left and positive values extend right. An all-negative range extends to zero at the right edge. Nonnegative ranges continue to fill from the left using the configured minimum and maximum. Zero, missing data, and non-finite values show no bar. Values beyond the drawing range are clamped. Set `negativeColor` to distinguish the sides by color and keep the signed value visible as text. [Excel data bar options](https://support.microsoft.com/en-us/excel/use-conditional-formatting-to-highlight-information-in-excel)

```tsx
import { conditionalStyle } from '@opengrid-ui/plugin-charts';
import type { DataBarRule } from '@opengrid-ui/plugin-charts';

const changeBar: DataBarRule = {
  kind: 'bar', min: -80, max: 120, color: '#dbefe6', negativeColor: '#f5dcdc',
};

const changeColumn = {
  id: 'change', header: 'Change',
  value: ({ change }: { change: number | null }) => (
    <span style={{ display: 'block', width: '100%', ...conditionalStyle(change, changeBar) }}>
      {change ?? '—'}
    </span>
  ),
};
```

## Charts from a selection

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

The category column is identified by its column ID and can appear anywhere in the rectangle. When it is absent, one-based visual row numbers provide the categories. Expanded details are skipped, so those numbers can have gaps. Non-numeric cells become gaps, and columns without numbers are omitted. The chart represents the data available at invocation, including acknowledged edits and rows outside the rendered viewport.

The chart callback receives a complete selection after Core reads it in bounded windows. A superseded read or a changed data view releases the pending selection without publishing a chart. A failed or short window reports an error through `spreadsheet.onError`.

Host components can consume `ChartRange` directly or call `attachChart(container, adapter, data)` and use the returned cleanup function when the chart changes or unmounts.
