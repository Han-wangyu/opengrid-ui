import '@arco-design/web-react/es/_util/react-19-adapter';
import '@ant-design/v5-patch-for-react-19';
import '@arco-design/web-react/dist/css/arco.css';
import '@opengrid-ui/core/styles.css';
import '@opengrid-ui/pro/styles.css';
import '@opengrid-ui/plugin-pivot/styles.css';

import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ProGrid as ArcoGrid } from '@opengrid-ui/arco';
import { ProGrid as AntGrid } from '@opengrid-ui/antd';
import { Grid } from '@opengrid-ui/core';
import type { CellValue } from '@opengrid-ui/core';
import { createFormulaSession, FormulaError } from '@opengrid-ui/engine-wasm';
import type { FormulaValue } from '@opengrid-ui/engine-wasm';
import { PivotSidebar, uniqueValues, usePivot, visiblePivotColumns } from '@opengrid-ui/plugin-pivot';
import type { FilterExpression, PivotColumnState, PivotLayout, SidebarFilterSettings, SidebarLabels } from '@opengrid-ui/plugin-pivot';
import { Sparkline, conditionalStyle } from '@opengrid-ui/plugin-charts';
import type { ExportSnapshot, GridQuery, GridRequest, OpenExportSnapshot, ProColumn } from '@opengrid-ui/pro';
import { ChartExample } from './chart-example';
import { messages } from './locale';
import type { Language } from './locale';

const ServerGroups = lazy(() => import('./server-groups').then(module => ({ default: module.ServerGroups })));

const words = {
  en: {
    all: 'All', draft: 'Draft', paid: 'Paid', invoice: 'Invoice', account: 'Account', region: 'Region',
    status: 'Status', amount: 'Amount', workbook: 'Workbook', fetch: 'Download .xlsx', open: 'Import CSV or XLSX',
    importing: 'Reading file…', cancelImport: 'Cancel import',
    formula: 'Formula', first: 'Q1 amount', second: 'Q2 amount', result: 'Result', activity: 'Quarterly activity',
    group: 'Group', mode: 'Design system', title: 'Invoices', pivot: 'Pivot report', calculateError: 'Unable to calculate the result.',
    sampleRows: 'Sample rows', pivotEngine: 'Pivot engine',
  },
  zh: {
    all: '全部', draft: '草稿', paid: '已付款', invoice: '单号', account: '客户', region: '区域',
    status: '状态', amount: '金额', workbook: '工作簿', fetch: '下载 .xlsx', open: '导入 CSV 或 XLSX',
    importing: '正在读取文件…', cancelImport: '取消导入',
    formula: '公式', first: '一季度金额', second: '二季度金额', result: '结果', activity: '季度趋势',
    group: '分组', mode: '设计体系', title: '发票', pivot: '透视报表', calculateError: '计算结果失败。',
    sampleRows: '样例行数', pivotEngine: '透视引擎',
  },
};
const invoices = [
  { id: 'A-104', account: 'Lumen', region: 'East', status: 'paid', amount: 230 },
  { id: 'A-105', account: 'Morrow', region: 'West', status: 'draft', amount: 180 },
  { id: 'A-106', account: 'Northwind', region: 'East', status: 'paid', amount: 450 },
  { id: 'A-107', account: 'Pillar', region: 'South', status: 'draft', amount: 65 },
  { id: 'A-108', account: 'Amber', region: 'South', status: 'paid', amount: 212 },
];
type Invoice = typeof invoices[number];
const rowId = (row: Invoice) => row.id;
const tabsCount = async () => ({ all: 5, paid: 3, draft: 2 });
const locale = (language: Language) => language === 'zh' ? 'zh-CN' as const : 'en-US' as const;
const readValue = (row: Invoice, id: string): CellValue => row[id as keyof Invoice] ?? null;
function matchingInvoices(query: Omit<GridQuery, 'pagination'>) {
  const filters = new Map(query.filters.map(filter => [filter.id, filter.values]));
  const found = invoices.filter(row => {
    const search = filters.get('account')?.[0];
    const status = filters.get('status')?.[0];
    return (!search || row.account.toLowerCase().includes(String(search).toLowerCase()))
      && (!status || status === row.status)
      && (!query.activeTab || query.activeTab === 'all' || row.status === query.activeTab);
  });
  const sort = query.sorting.find(item => item.id === 'amount');
  if (sort) found.sort((a, b) => (sort.desc ? -1 : 1) * (a.amount - b.amount));
  return found;
}

const request: GridRequest<Invoice> = async query => {
  const found = matchingInvoices(query);
  const start = (query.pagination.page - 1) * query.pagination.pageSize;
  return { rows: found.slice(start, start + query.pagination.pageSize), total: found.length };
};

const openInvoiceExport: OpenExportSnapshot<Invoice> = query => {
  const rows = matchingInvoices(query);
  const revision = 'invoices-v1';
  return {
    revision, total: rows.length, blockSize: 2,
    async read([start, end], expectedRevision, signal) {
      signal.throwIfAborted();
      if (expectedRevision !== revision) throw new Error('Export snapshot revision changed');
      return { revision, rows: rows.slice(start, end) };
    },
  };
};

async function download({ rows, columns, source, signal }: Pick<ExportSnapshot<Invoice>, 'rows' | 'columns' | 'source' | 'signal'>) {
  const { writeWorkbook } = await import('@opengrid-ui/plugin-excel');
  async function* cells() {
    for await (const row of source?.rows ?? rows) yield columns.map(column => readValue(row, column.id));
  }
  const bytes = await writeWorkbook([{
    name: 'Invoices',
    columns: columns.map(column => ({ id: column.id, header: String(column.title ?? column.id), width: 16 })),
    rows: cells(),
  }], signal ? { signal } : {});
  signal?.throwIfAborted();
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'opengrid-invoices.xlsx';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function Crud({ language }: { language: Language }) {
  const text = words[language];
  const [design, setDesign] = useState('antd');
  const Component = design === 'arco' ? ArcoGrid : AntGrid;
  const columns: ProColumn<Invoice>[] = [
    { id: 'id', title: text.invoice, pin: 'left', width: 100, valueType: 'code' },
    { id: 'account', title: text.account, width: 180, query: true, copyable: true },
    { id: 'status', title: text.status, width: 140, valueType: 'badge', query: true, filter: true, valueEnum: [
      { label: text.paid, value: 'paid', color: '#337a57' }, { label: text.draft, value: 'draft', color: '#bc762e' },
    ] },
    { id: 'amount', title: text.amount, width: 160, align: 'right', valueType: 'money', sortable: true },
  ];
  return <>
    <div className="form-row">
      <label>{text.mode}<select value={design} onChange={event => setDesign(event.currentTarget.value)}>
        <option value="antd">Ant Design</option><option value="arco">Arco Design</option>
      </select></label>
    </div>
    <Component columns={columns} getRowId={rowId} request={request} requestCounts={tabsCount}
      defaultActiveTab="all" label={text.title} defaultPagination={{ page: 1, pageSize: 3 }}
      tabs={[{ id: 'all', label: text.all }, { id: 'paid', label: text.paid }, { id: 'draft', label: text.draft }]}
      mode="light" gridLocale={locale(language)} selectable columnReordering openExportSnapshot={openInvoiceExport}
      exportXlsx={download} persistence={{ key: 'demo-invoices' }}
      form={{ autoSearch: 300 }} />
  </>;
}

function Pivot({ language }: { language: Language }) {
  const text = words[language];
  const [layout, setLayout] = useState<PivotLayout>({ rows: ['region'], columns: [], measures: [{ columnId: 'amount', aggregate: 'sum' }] });
  const [filter, setFilter] = useState<FilterExpression>();
  const [columnState, setColumnState] = useState<PivotColumnState>({});
  const [large, setLarge] = useState(false);
  const rows = useMemo(() => large ? Array.from({ length: 500_000 }, (_, index) => invoices[index % invoices.length]!) : invoices, [large]);
  const { report, backend, pending, error } = usePivot(rows, {
    rowFields: layout.rows, columnFields: layout.columns, measures: layout.measures, value: readValue, filter,
  });
  const labels: Partial<SidebarLabels> | undefined = language === 'zh' ? {
    title: '透视与分组', fields: '字段', rows: '行', columns: '列', measures: '汇总', add: '添加', remove: '移除',
    columnsTab: '结果列', filtersTab: '筛选', pivotTab: '透视布局', moveUp: '上移', moveDown: '下移',
    applyFilters: '应用筛选', clearFilters: '清除筛选', customReducer: '自定义',
    reducers: { sum: '求和', avg: '平均', min: '最小值', max: '最大值', count: '计数', first: '首项', last: '末项' },
  } : undefined;
  const filterLabels: SidebarFilterSettings['labels'] = language === 'zh' ? {
    join: '匹配条件', and: '满足全部条件', or: '满足任一条件', field: '字段', operator: '运算符', value: '值',
    secondValue: '上限', addRule: '添加条件', addGroup: '添加条件组', remove: '移除',
    options: { equal: '等于', notEqual: '不等于', contains: '包含', startsWith: '开头为', greater: '大于',
      less: '小于', between: '介于', empty: '为空', in: '在集合内' },
  } : undefined;
  const fields = [{ id: 'region', label: text.region }, { id: 'status', label: text.status }, { id: 'amount', label: text.amount, numeric: true }];
  const setOptions = useMemo(() => {
    const count = large ? 100_000 : 1;
    return {
      region: uniqueValues(invoices, row => row.region).map(option => ({ ...option, count: option.count * count })),
      status: uniqueValues(invoices, row => row.status).map(option => ({ ...option, count: option.count * count })),
    };
  }, [large]);
  const multipleMeasures = new Set(report.columns.map(column => column.measure)).size > 1;
  const columns = [
    { id: 'group', header: text.group, label: text.group, value: (row: typeof report.rows[number]) => row.dimensions.join(' / ') },
    ...report.columns.map(column => {
      const dimension = column.dimensions.map(value => value ?? '—').join(' / ');
      const reducer = column.measure.aggregate;
      const name = fields.find(field => field.id === column.measure.columnId)?.label ?? column.measure.columnId;
      const measure = column.measure.label ?? (typeof reducer === 'string' ? name + ' · ' + (labels?.reducers?.[reducer] ?? reducer) : name);
      const label = multipleMeasures ? [dimension, measure].filter(Boolean).join(' · ') : dimension || name;
      return { id: column.id, header: label, label, value: (row: typeof report.rows[number]) => row.values[column.id] };
    }),
  ];
  return <div className="pivot-play">
    <div aria-busy={pending}>
      <div className="form-row">
        <label>{text.sampleRows} <select value={large ? '500000' : '5'} onChange={event => setLarge(event.currentTarget.value === '500000')}>
          <option value="5">5</option><option value="500000">500,000</option>
        </select></label>
        {!pending && <output aria-label={text.pivotEngine}>{backend === 'wasm' ? 'WebAssembly' : 'JavaScript'}</output>}
      </div>
      {error !== undefined && <p role="alert">{text.calculateError}</p>}
      <Grid label={text.pivot} rows={report.rows} getRowId={row => row.id} columns={visiblePivotColumns(columns, columnState)} />
    </div>
    <PivotSidebar fields={fields} value={layout} onChange={setLayout} {...(labels && { labels })}
      columnSettings={{ fields: columns, value: columnState, onChange: setColumnState }}
      filters={{ value: filter, onChange: setFilter, setOptions, ...(filterLabels && { labels: filterLabels }) }} />
  </div>;
}

function Formulas({ language }: { language: Language }) {
  const text = words[language];
  const active = useRef<ReturnType<typeof createFormulaSession> | undefined>(undefined);
  const [input, setInput] = useState('=SUM(A1:A2)');
  const [values, setValues] = useState([230, 450]);
  const [outcome, setOutcome] = useState<FormulaValue>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const sheet = createFormulaSession({ A1: 230, A2: 450, B1: '=SUM(A1:A2)' });
    active.current = sheet;
    void sheet.get('B1').then(value => {
      if (active.current === sheet) setOutcome(value);
    }, () => { if (active.current === sheet) setError(true); });
    return () => { active.current = undefined; sheet.dispose(); };
  }, []);
  function apply(changes: Record<string, CellValue>) {
    const sheet = active.current;
    if (!sheet) return;
    void sheet.apply(changes).then(updates => {
      if (active.current !== sheet) return;
      setError(false);
      const value = updates.get('B1');
      if (value !== undefined) setOutcome(value);
    }, () => { if (active.current === sheet) setError(true); });
  }
  const metric = typeof outcome === 'number' ? outcome : null;
  return <>
    <div className="form-row">
      {values.map((value, index) => <label key={index}>{index ? text.second : text.first}
        <input type="number" value={Number.isFinite(value) ? value : ''} onChange={event => {
          const next = event.currentTarget.valueAsNumber;
          apply({ ['A' + String(index + 1)]: Number.isFinite(next) ? next : null });
          setValues(previous => previous.map((old, offset) => offset === index ? next : old));
        }} /></label>)}
    </div>
    <div className="form-row">
      <label>{text.formula} <input value={input} spellCheck={false} onChange={event => {
        setInput(event.currentTarget.value);
        apply({ B1: event.currentTarget.value });
      }} /></label>
      <output className="formula-output" aria-label={text.result} style={conditionalStyle(metric, {
        kind: 'bar', min: -1000, max: 1000, color: '#dff1e6', negativeColor: '#f5dcdc',
      })}>
        {outcome instanceof FormulaError ? outcome.code : outcome}
      </output>
      <Sparkline kind="area" label={text.activity} values={[150, values[0]!, 300, values[1]!]} />
    </div>
    {error && <p role="alert">{text.calculateError}</p>}
  </>;
}

function Excel({ language }: { language: Language }) {
  const text = words[language];
  const [rows, setRows] = useState<readonly (readonly CellValue[])[]>([]);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => {
    active.current?.abort();
    active.current = undefined;
  }, []);

  const read = async (file: File) => {
    active.current?.abort();
    const operation = new AbortController();
    active.current = operation;
    const { signal } = operation;
    setError('');
    setImporting(true);
    try {
      const { readCSV, readWorkbook } = await import('@opengrid-ui/plugin-excel');
      const preview: CellValue[][] = [];
      if (file.name.toLowerCase().endsWith('.csv')) {
        for await (const row of readCSV(file, { signal })) { preview.push(row); if (preview.length === 40) break; }
      } else {
        for await (const row of readWorkbook(file, signal)) { preview.push(row.cells); if (preview.length === 40) break; }
      }
      if (!signal.aborted) setRows(preview);
    } catch (reason) {
      if (!signal.aborted) setError(String(reason));
    } finally {
      if (active.current === operation) {
        active.current = undefined;
        setImporting(false);
      }
    }
  };
  const cols = (rows[0] ?? []).map((heading, index) => ({
    id: String(index), header: String(heading ?? ''), value: (row: readonly CellValue[]) => row[index],
  }));
  return <>
    <div className="form-row">
      <button type="button" onClick={() => {
        void download({ rows: invoices, columns: [
          { id: 'id', title: text.invoice }, { id: 'account', title: text.account }, { id: 'amount', title: text.amount },
        ] }).catch(reason => setError(String(reason)));
      }}>{text.fetch}</button>
      <label>{text.open}<input type="file" accept=".csv,.xlsx" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void read(file);
      }} /></label>
      {importing && <>
        <span role="status">{text.importing}</span>
        <button type="button" onClick={() => { active.current?.abort(); }}>{text.cancelImport}</button>
      </>}
    </div>
    {error && <p role="alert">{error}</p>}
    {rows.length > 0 && <Grid label={text.workbook} columns={cols} rows={rows.slice(1)} getRowId={(_, index) => index} height={320} />}
  </>;
}

const demos = { crud: Crud, pivot: Pivot, formula: Formulas, excel: Excel, charts: ChartExample, server: ServerGroups };
export function Workflows({ language }: { language: Language }) {
  const [active, setActive] = useState<keyof typeof demos>('crud');
  const Demo = demos[active];
  return <div className="workflow">
    <div className="workflow-tabs" role="tablist" aria-label={messages[language].examples}>
      {(Object.keys(demos) as (keyof typeof demos)[]).map(key => <button key={key} type="button" role="tab"
        onClick={() => setActive(key)} aria-selected={active === key}>{messages[language][key]}</button>)}
    </div>
    <div role="tabpanel" aria-label={messages[language][active]}>
      <Suspense fallback={<p role="status">{messages[language].loading}</p>}><Demo language={language} /></Suspense>
    </div>
  </div>;
}
