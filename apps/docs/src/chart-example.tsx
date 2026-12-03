import React, { useEffect, useState } from 'react';
import { computedSource, createDefaultEngine, Grid, patchCommit } from '@opengrid-ui/core';
import type { ComputedRow, GridRowSource, PatchCommit } from '@opengrid-ui/core';
import { chartMenuItem, Sparkline } from '@opengrid-ui/plugin-charts';
import type { ChartRange } from '@opengrid-ui/plugin-charts';
import type { Language } from './locale';

const copy = {
  en: {
    grid: 'Monthly sales', month: 'Month', sales: 'Sales', costs: 'Costs', make: 'Chart selection',
    chart: 'Selected data', empty: 'Select at least one column with numbers.',
    help: 'Select a rectangle. Open its context menu with a right-click or Shift+F10, then choose Chart selection.',
  },
  zh: {
    grid: '月度销售', month: '月份', sales: '销售额', costs: '成本', make: '用选区生成图表',
    chart: '选区数据', empty: '请选中至少一列数字。',
    help: '框选数据后，右键单击或按 Shift+F10 打开菜单，再选择「用选区生成图表」。',
  },
};

export function ChartExample({ language }: { language: Language }) {
  const text = copy[language];
  const [session, setSession] = useState<{ source: GridRowSource<ComputedRow>; commit: PatchCommit }>();
  const [chart, setChart] = useState<ChartRange>();
  const [error, setError] = useState('');
  useEffect(() => {
    const engine = createDefaultEngine(4);
    let active = true;
    let revision = 0;
    const commit = patchCommit(engine, {
      schemaVersion: 1, revision: () => revision,
      async change(ack) {
        revision = ack.revision;
        await refresh();
      },
    });
    async function refresh() {
      const view = await engine.view('sales', {});
      if (active) setSession({ source: computedSource(engine, view), commit });
    }
    void engine.reset({
      length: 4, schemaVersion: 1,
      columns: { month: ['2026-01', '2026-02', '2026-03', '2026-04'], sales: [140, 190, 175, 215], costs: [120, 133, 116, 138] },
    }).then(refresh).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; engine.dispose(); };
  }, []);
  const columns = { month: text.month, sales: text.sales, costs: text.costs };
  return <>
    <p className="chart-instruction">{text.help}</p>
    {error && <p role="alert">{error}</p>}
    {session && <Grid<ComputedRow>
      label={text.grid}
      source={session.source}
      getRowId={(_, index) => index}
      height={200}
      columns={Object.entries(columns).map(([id, header]) => ({ id, header, width: 120, value: row => row[id] }))}
      spreadsheet={{
        value: (row, id) => row[id] ?? null,
        commit: session.commit,
        canEdit: (_, id) => id !== 'month',
        onError: reason => setError(String(reason)),
        ...(language === 'zh' && { labels: {
          editor: '编辑单元格', fill: '填充选区', copy: '复制', undo: '撤销', redo: '重做',
          count: '计数', sum: '总和', average: '平均值', min: '最小值', max: '最大值',
        } }),
        contextMenu: [chartMenuItem({ label: text.make, chartLabel: text.chart, categoryColumn: 'month', columns, onChart: setChart })],
      }}
    />}
    {chart && <section aria-label={text.chart} aria-live="polite" className="chart-result">
      {chart.series.length === 0 && <p>{text.empty}</p>}
      {chart.series.map(series => <figure key={series.name}>
        <figcaption>{series.name}</figcaption>
        <Sparkline kind="bar" label={series.name} values={series.values} width={270} height={86} />
        <dl style={{ gridTemplateColumns: `repeat(${chart.categories.length}, minmax(0, 1fr))` }}>{chart.categories.map((category, index) => <div key={index}>
          <dt>{category}</dt><dd>{series.values[index] ?? '—'}</dd>
        </div>)}</dl>
      </figure>)}
    </section>}
  </>;
}
