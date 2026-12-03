import '@arco-design/web-react/es/_util/react-19-adapter';
import '@ant-design/v5-patch-for-react-19';
import '@arco-design/web-react/dist/css/arco.css';
import '@opengrid-ui/core/styles.css';
import './style.css';

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArcoGridTheme } from '@opengrid-ui/arco';
import { AntdGridTheme } from '@opengrid-ui/antd';
import { Grid } from '@opengrid-ui/core';
import type { ComputedRow, GridHandle } from '@opengrid-ui/core';
import { makeColumns } from './dataset';
import { useBenchmark } from './run';

const params = new URLSearchParams(location.search);
const initialRows = params.get('rows') === '50000' ? 50_000 : 500_000;
const columnCount = 28;
const editable = params.has('sheet');
const initialWasm = params.get('engine') === 'wasm';
const identity = (row: ComputedRow) => String(row.sequence);

function Benchmark({ length, wasm }: { length: number; wasm: boolean }) {
  const { source, scope, timing, sorting, sort, error, setError, commit, restart } = useBenchmark(length, columnCount, editable, wasm);
  const [design, setDesign] = useState<'arco' | 'antd'>('antd');
  const [mode, setMode] = useState<'light' | 'dark'>('light');
  const handle = useRef<GridHandle<ComputedRow>>(null);
  const columns = useMemo(() => makeColumns(columnCount), []);
  const onError = useCallback((reason: unknown) => setError(String(reason)), [setError]);
  const Theme = design === 'arco' ? ArcoGridTheme : AntdGridTheme;
  return <>
    <div className="controls">
      <label>Theme
        <select value={design} onChange={event => setDesign(event.currentTarget.value === 'arco' ? 'arco' : 'antd')}>
          <option value="antd">Ant Design</option><option value="arco">Arco Design</option>
        </select>
      </label>
      <label>Mode
        <select value={mode} onChange={event => setMode(event.currentTarget.value === 'dark' ? 'dark' : 'light')}>
          <option value="light">Light</option><option value="dark">Dark</option>
        </select>
      </label>
      <button type="button" onClick={() => handle.current?.scrollToRow(0)}>First row</button>
      <button type="button" onClick={() => handle.current?.scrollToRow(length - 1)}>Last row</button>
      {editable && <button type="button" onClick={() => { void restart(); }}>Restart worker</button>}
    </div>
    <div className="metrics" aria-live="polite">
      {[
        ['Rows', new Intl.NumberFormat('en-US').format(length)],
        ['Data ingest', timing.ingestionMs?.toFixed(1)],
        ['Viewport paint', timing.paintMs?.toFixed(1)],
        ['Column sort', timing.sortMs?.toFixed(1)],
      ].map(([name, value]) => <div key={name}><span>{name}</span><strong>{value === undefined ? '—' : name === 'Rows' ? value : `${value} ms`}</strong></div>)}
    </div>
    {error && <p role="alert">{error}</p>}
    <div ref={scope} aria-busy={!source}>
      <Theme mode={mode}>
        <Grid<ComputedRow>
          label="Benchmark grid" columns={columns} {...(source && { source })} rowHeight={36} height={480}
          getRowId={identity} handle={handle} sorting={sorting} onSortChange={sort}
          onViewportError={onError}
          {...(commit && { spreadsheet: {
            commit, value: (row, col) => row[col] ?? null, canEdit: (_, col) => col !== 'sequence',
            onError,
          } })}
        />
      </Theme>
    </div>
  </>;
}

function App() {
  const [length, setLength] = useState(initialRows);
  const [wasm, setWasm] = useState(initialWasm);
  return <main>
    <header>
      <div><a href="https://github.com/Han-wangyu/opengrid-ui">OpenGrid</a><h1>Viewport benchmark</h1></div>
      <label>Dataset
        <select value={length} onChange={event => setLength(Number(event.currentTarget.value))}>
          <option value={50_000}>50,000 rows</option><option value={500_000}>500,000 rows</option>
        </select>
      </label>
    </header>
    <label>Engine
      <select value={wasm ? 'wasm' : 'js'} onChange={event => setWasm(event.currentTarget.value === 'wasm')}>
        <option value="js">JavaScript Worker</option><option value="wasm">Rust/WASM Worker</option>
      </select>
    </label>
    <Benchmark key={`${length}:${wasm}`} length={length} wasm={wasm} />
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
