import { ProGrid as AntdGrid, fromAntdColumns } from '@opengrid-ui/antd';
import { ProGrid as ArcoGrid, fromArcoColumns } from '@opengrid-ui/arco';
import { createGrid, defineOptions } from '@opengrid-ui/compat';
import { createGrid as createGridLegacy } from '@opengrid-ui/compat/react17';
import { createColumnMenuHarness, compatColumnSeeder } from '@opengrid-ui/compat/column-menu';
import type { CompatColumnMenu } from '@opengrid-ui/compat/column-menu';
import { mountClientGrid, mountLegacyGrid } from '@opengrid-ui/compat/react-host';
import type { MountResult } from '@opengrid-ui/compat/react-host';
import { Grid, patchCommit } from '@opengrid-ui/core';
import type { ComputeEngine, Dataset } from '@opengrid-ui/core';
import { createColumnEngine } from '@opengrid-ui/core/engine';
import { startComputeWorker } from '@opengrid-ui/core/worker-host';
import { createFormulaSheet, createWasmEngine } from '@opengrid-ui/engine-wasm';
import { Icon } from '@opengrid-ui/icons';
import { Sparkline, chartMenuItem } from '@opengrid-ui/plugin-charts';
import { readCSV, writeWorkbook } from '@opengrid-ui/plugin-excel';
import { PivotSidebar, pivot } from '@opengrid-ui/plugin-pivot';
import { ProGrid } from '@opengrid-ui/pro';
import type { ProGridProps } from '@opengrid-ui/pro';

interface Invoice {
  id: string;
  total: number;
}

const invoice = { id: 'A-104', total: 230 };
const rows: readonly Invoice[] = [invoice];
const options: ProGridProps<Invoice> = {
  rows, getRowId: row => row.id,
  columns: [{ id: 'total', title: 'Total', field: 'total', valueType: 'money' }],
};
const data: Dataset = {
  length: rows.length, rowIds: rows.map(row => row.id), schemaVersion: 1,
  columns: { total: Float64Array.from(rows, row => row.total) },
};

export async function checkPublishedImports(bytes: ArrayBuffer) {
  const engine: ComputeEngine = await createWasmEngine(createColumnEngine, { bytes });
  await engine.reset(data);
  const { viewId, revision } = await engine.view('invoices', {});
  const summary = await engine.summarize?.({ viewId, revision, ranges: [{ rowRange: [0, 1], columnIds: ['total'] }] });
  const commit = patchCommit(engine, { schemaVersion: 1, revision: () => 0, change() {} });
  const report = pivot(rows, { rowFields: [], measures: [{ columnId: 'total', aggregate: 'sum' }],
    value: (row, field) => row[field as keyof Invoice],
  });
  const migration = {
    antd: fromAntdColumns<Invoice>([{ title: 'Total', dataIndex: 'total' }]),
    arco: fromArcoColumns<Invoice>([{ title: 'Total', dataIndex: 'total' }]),
  };
  const mountResult: MountResult = null;
  const menuDialect: CompatColumnMenu | null = null;
  return {
    core: { Grid: Grid<Invoice>, engine, commit, summary, startComputeWorker },
    pro: { ProGrid: ProGrid<Invoice>, options },
    compat: { createGrid, createGridLegacy, compatOptions: defineOptions({ rowData: rows }) },
    subpaths: { mountClientGrid, mountLegacyGrid, createColumnMenuHarness, compatColumnSeeder, mountResult, menuDialect },
    adapters: { AntdGrid: AntdGrid<Invoice>, ArcoGrid: ArcoGrid<Invoice>, migration },
    worksheet: { createFormulaSheet, readCSV, writeWorkbook },
    analytics: { report, PivotSidebar, Sparkline, chartMenuItem },
    Icon,
  };
}
