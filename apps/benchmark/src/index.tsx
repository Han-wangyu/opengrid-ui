import '@arco-design/web-react/es/_util/react-19-adapter';
import '@ant-design/v5-patch-for-react-19';
import '@arco-design/web-react/dist/css/arco.css';
import '@opengrid-ui/core/styles.css';
import './style.css';

import React, { useCallback, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import { ArcoGridTheme } from '@opengrid-ui/arco';
import { AntdGridTheme } from '@opengrid-ui/antd';
import { Grid } from '@opengrid-ui/core';
import type { ColumnReorderingOptions, ComputedRow, GridHandle } from '@opengrid-ui/core';
import { makeColumns } from './dataset';
import { useBenchmark } from './run';
import { FpsMetric } from './fps';

const params = new URLSearchParams(location.search);
const initialRows = params.get('rows') === '50000' ? 50_000 : 500_000;
const columnCount = 28;
const editable = params.has('sheet');
const initialEngine = params.get('engine') === 'wasm' ? 'wasm' : params.get('engine') === 'compare' ? 'compare' : 'js';
const embed = params.has('embed');
const chinese = params.get('lang') === 'zh';
const labels = chinese ? {
  grid: '压测表格', theme: '主题', light: '浅色', dark: '深色', mode: '外观', first: '首行', last: '末行',
  restart: '重启 Worker', rows: '行数', ingest: '数据摄入', paint: '视口绘制', sort: '列排序', dataset: '数据集',
  title: '视口压测', engine: '计算引擎', small: '5 万行', large: '50 万行',
  compare: '同屏对比', sortBoth: '两侧按营收排序', bothFirst: '两侧跳到首行', bothLast: '两侧跳到末行',
  comparisonNote: '两侧使用相同的列、行数和排序命令，各自记录耗时。同屏结果包含并行运行的开销。',
} : {
  grid: 'Benchmark grid', theme: 'Theme', light: 'Light', dark: 'Dark', mode: 'Mode', first: 'First row', last: 'Last row',
  restart: 'Restart worker', rows: 'Rows', ingest: 'Data ingest', paint: 'Viewport paint', sort: 'Column sort', dataset: 'Dataset',
  title: 'Viewport benchmark', engine: 'Engine', small: '50,000 rows', large: '500,000 rows',
  compare: 'Side by side', sortBoth: 'Sort both by revenue', bothFirst: 'Both to first row', bothLast: 'Both to last row',
  comparisonNote: 'Both workers use the same columns, row count and sort command. Timings include concurrent execution.',
};
if (embed) document.body.classList.add('embedded');
if (chinese) document.documentElement.lang = 'zh-CN';
const identity = (row: ComputedRow) => String(row.sequence);
const cellValue = (row: ComputedRow, column: string) => row[column] ?? null;
const columnReordering: ColumnReorderingOptions = chinese ? {
  labels: {
    move: header => `移动${header}`,
    picked: header => `已选中${header}。点按目标列的手柄，或按 Escape 取消。`,
    moved: (header, target, side) => `已将${header}移到${target}${side === 'before' ? '之前' : '之后'}。`,
  },
} : {};

type Design = 'arco' | 'antd';
type Mode = 'light' | 'dark';
type BenchmarkResult = ReturnType<typeof useBenchmark>;
type PanelHandle = RefObject<GridHandle<ComputedRow> | null>;

function Appearance({ design, mode, setDesign, setMode }: {
  design: Design; mode: Mode; setDesign(design: Design): void; setMode(mode: Mode): void;
}) {
  return <>
    <label>{labels.theme}
      <select value={design} onChange={event => setDesign(event.currentTarget.value === 'arco' ? 'arco' : 'antd')}>
        <option value="antd">Ant Design</option><option value="arco">Arco Design</option>
      </select>
    </label>
    <label>{labels.mode}
      <select value={mode} onChange={event => setMode(event.currentTarget.value === 'dark' ? 'dark' : 'light')}>
        <option value="light">{labels.light}</option><option value="dark">{labels.dark}</option>
      </select>
    </label>
  </>;
}

function BenchmarkPanel({ length, bench, design, mode, handle, fps }: {
  length: number;
  bench: BenchmarkResult;
  design: Design;
  mode: Mode;
  handle: PanelHandle;
  fps: boolean;
}) {
  const { source, scope, timing, sorting, sort, error, setError, commit } = bench;
  const columns = useMemo(() => makeColumns(columnCount, chinese), []);
  const onError = useCallback((reason: unknown) => setError(String(reason)), [setError]);
  const Theme = design === 'arco' ? ArcoGridTheme : AntdGridTheme;
  return <>
    <div className="metrics" aria-live="polite">
      {[
        [labels.rows, new Intl.NumberFormat(chinese ? 'zh-CN' : 'en-US').format(length)],
        [labels.ingest, timing.ingestionMs?.toFixed(1)],
        [labels.paint, timing.paintMs?.toFixed(1)],
        [labels.sort, timing.sortMs?.toFixed(1)],
      ].map(([name, value]) => <div key={name}><span>{name}</span><strong>{value === undefined ? '—' : name === labels.rows ? value : `${value} ms`}</strong></div>)}
      {fps && <FpsMetric />}
    </div>
    {error && <p role="alert">{error}</p>}
    <div ref={scope} aria-busy={!source}>
      <Theme mode={mode}>
        <Grid<ComputedRow>
          label={labels.grid} columns={columns} {...(source && { source, onSortChange: sort })} rowHeight={36} height={480}
          getRowId={identity} handle={handle} sorting={sorting}
          onViewportError={onError}
          {...(commit && { columnReordering, spreadsheet: {
            commit, value: cellValue, canEdit: (_, col) => col !== 'sequence',
            statusBar: 'source' as const,
            onError,
            ...(chinese && { labels: {
              editor: '编辑单元格', fill: '填充选区', copy: '复制', undo: '撤销', redo: '重做',
              count: '计数', sum: '总和', average: '平均值', min: '最小值', max: '最大值',
            } }),
          } })}
        />
      </Theme>
    </div>
  </>;
}

function useAppearance() {
  const [design, setDesign] = useState<Design>('antd');
  const [mode, setMode] = useState<Mode>('light');
  return { design, mode, setDesign, setMode };
}

function Benchmark({ length, wasm }: { length: number; wasm: boolean }) {
  const bench = useBenchmark(length, columnCount, editable, wasm);
  const appearance = useAppearance();
  const handle = useRef<GridHandle<ComputedRow>>(null);
  return <>
    <div className="controls">
      <Appearance {...appearance} />
      <button type="button" onClick={() => handle.current?.scrollToRow(0)}>{labels.first}</button>
      <button type="button" onClick={() => handle.current?.scrollToRow(length - 1)}>{labels.last}</button>
      {editable && <button type="button" onClick={() => { void bench.restart(); }}>{labels.restart}</button>}
    </div>
    <BenchmarkPanel length={length} bench={bench} {...appearance} handle={handle} fps={params.has('fps')} />
  </>;
}

function Comparison({ length }: { length: number }) {
  const js = useBenchmark(length, columnCount, false, false, false);
  const wasm = useBenchmark(length, columnCount, false, true, false);
  const appearance = useAppearance();
  const jsGrid = useRef<GridHandle<ComputedRow>>(null);
  const wasmGrid = useRef<GridHandle<ComputedRow>>(null);
  const direction = useRef(false);
  const ready = !!js.source && !!wasm.source;
  function jump(index: number) {
    jsGrid.current?.scrollToRow(index);
    wasmGrid.current?.scrollToRow(index);
  }
  function sortBoth() {
    const sorting = [{ id: 'revenue', desc: direction.current }];
    direction.current = !direction.current;
    jump(0);
    void js.sort(sorting);
    void wasm.sort(sorting);
  }

  return <div className="comparison">
    <p className="comparison-note">{labels.comparisonNote}</p>
    <div className="controls">
      <Appearance {...appearance} />
      <button type="button" disabled={!ready} onClick={sortBoth}>{labels.sortBoth}</button>
      <button type="button" disabled={!ready} onClick={() => jump(0)}>{labels.bothFirst}</button>
      <button type="button" disabled={!ready} onClick={() => jump(length - 1)}>{labels.bothLast}</button>
    </div>
    <div className="benchmark-pair">
      <section aria-labelledby="og-bench-js" className="benchmark-lane">
        <h2 id="og-bench-js">JavaScript Worker</h2>
        <BenchmarkPanel length={length} bench={js} {...appearance} handle={jsGrid} fps={false} />
      </section>
      <section aria-labelledby="og-bench-wasm" className="benchmark-lane">
        <h2 id="og-bench-wasm">Rust/WASM Worker</h2>
        <BenchmarkPanel length={length} bench={wasm} {...appearance} handle={wasmGrid} fps={false} />
      </section>
    </div>
  </div>;
}

function App() {
  const [length, setLength] = useState(initialRows);
  const [engine, setEngine] = useState(initialEngine);
  return <main className={engine === 'compare' ? 'benchmark-wide' : undefined}>
    <header>
      {!embed && <div><a href="https://github.com/Han-wangyu/opengrid-ui">OpenGrid</a><h1>{labels.title}</h1></div>}
      <label>{labels.dataset}
        <select value={length} onChange={event => setLength(Number(event.currentTarget.value))}>
          <option value={50_000}>{labels.small}</option><option value={500_000}>{labels.large}</option>
        </select>
      </label>
      <label>{labels.engine}
        <select value={engine} onChange={event => {
          const next = event.currentTarget.value;
          setEngine(next === 'wasm' || next === 'compare' ? next : 'js');
        }}>
          <option value="js">JavaScript Worker</option><option value="wasm">Rust/WASM Worker</option>
          {!embed && <option value="compare">{labels.compare}</option>}
        </select>
      </label>
    </header>
    {engine === 'compare' ? <Comparison key={length} length={length} />
      : <Benchmark key={`${length}:${engine}`} length={length} wasm={engine === 'wasm'} />}
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
