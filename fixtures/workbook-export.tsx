import React from 'react';
import { ProGrid } from '@opengrid-ui/arco';
import type { ExportSnapshot, GridQuery, GridRequest, OpenExportSnapshot, ProColumn } from '@opengrid-ui/pro';
import { writeWorkbook } from '@opengrid-ui/plugin-excel';

const records = Array.from({ length: 1_203 }, (_, amount) =>
  ({ title: 'Record ' + amount, amount, status: amount < 1_201 ? 'open' : 'closed', revision: 1 }));
type RecordRow = typeof records[number];
const columns: ProColumn<RecordRow>[] = [
  { id: 'title', title: 'Record' },
  { id: 'amount', title: 'Amount', sortable: true },
  { id: 'revision', title: 'Revision' },
];

declare global {
  interface Window {
    workbookTrace?: {
      revision: number;
      hold: boolean;
      mismatch: boolean;
      opens: { query: Omit<GridQuery, 'pagination'>; revision: number }[];
      reads: { start: number; end: number; revision: string | number }[];
      closed: number[];
      aborted: number;
      resume?: () => void;
    };
  }
}

function trace() {
  return window.workbookTrace ??= { revision: 1, hold: true, mismatch: false, opens: [], reads: [], closed: [], aborted: 0 };
}

function matching(query: Omit<GridQuery, 'pagination'>, revision: number) {
  const rows = records.filter(row => row.status === query.activeTab).map(row => ({ ...row, revision }));
  if (query.sorting[0]?.desc) rows.reverse();
  return rows;
}

const request: GridRequest<RecordRow> = async query => {
  const rows = matching(query, trace().revision);
  const start = (query.pagination.page - 1) * query.pagination.pageSize;
  return { rows: rows.slice(start, start + query.pagination.pageSize), total: rows.length };
};

const ignoreAbort = new URLSearchParams(window.location.search).get('ignore-export-abort');

function holdReply(signal: AbortSignal, ignore: boolean) {
  const current = trace();
  current.hold = false;
  return new Promise<void>((resolve, reject) => {
    function abort() {
      current.aborted++;
      if (!ignore) reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
    current.resume = () => { signal.removeEventListener('abort', abort); resolve(); };
  });
}

const open: OpenExportSnapshot<RecordRow> = async (query, signal) => {
  const current = trace();
  const { revision } = current;
  current.opens.push({ query, revision });
  if (current.hold && ignoreAbort === 'open') await holdReply(signal, true);
  const rows = matching(query, revision);
  return {
    total: rows.length, revision,
    async read([start, end], expected, signal) {
      current.reads.push({ start, end, revision: expected });
      if (current.hold) await holdReply(signal, ignoreAbort === 'read');
      return { revision: current.mismatch && start > 0 ? revision + 1 : revision, rows: rows.slice(start, end) };
    },
    close() { current.closed.push(revision); },
  };
};

async function exportWorkbook({ source, signal, rows, columns: visible }: ExportSnapshot<RecordRow>) {
  async function* cells() {
    for await (const row of source?.rows ?? rows) yield visible.map(column => row[column.id as keyof RecordRow]);
  }
  const bytes = await writeWorkbook([{ name: 'Records', rows: cells(),
    columns: visible.map(column => ({ id: column.id, header: String(column.title) })),
  }], signal ? { signal } : {});
  signal?.throwIfAborted();
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'records.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function WorkbookExportFixture() {
  return <>
    <button type="button" onClick={() => { trace().revision++; }}>Advance revision</button>
    <button type="button" onClick={() => { trace().mismatch = true; }}>Return a different revision</button>
    <ProGrid columns={columns} getRowId={row => row.title} request={request} label="Versioned export" locale="en-US"
      tabs={[{ id: 'open', label: 'Open records' }, { id: 'closed', label: 'Closed records' }]}
      defaultActiveTab="open" defaultSorting={[{ id: 'amount', desc: true }]}
      defaultPagination={{ page: 1, pageSize: 3 }}
      openExportSnapshot={open} exportXlsx={exportWorkbook} />
  </>;
}

export function WorkbookWriterFixture() {
  const current = React.useRef<AbortController | undefined>(undefined);
  const [status, setStatus] = React.useState('Ready');
  const [written, setWritten] = React.useState<number>();
  async function write() {
    const job = new AbortController();
    current.current = job;
    setStatus('Writing');
    let emitted = 0;
    function* rows() {
      while (emitted < 50_000) {
        emitted++;
        yield [`Invoice ${emitted}`, emitted, 'pending', 'EUR', emitted % 2 === 0, null];
      }
    }
    try {
      await writeWorkbook([{ name: 'Invoices', columns: [], headers: [], rows: rows() }], { signal: job.signal });
      setStatus('Written');
    } catch {
      setStatus(job.signal.aborted ? 'Cancelled' : 'Failed');
    } finally {
      current.current = undefined;
      setWritten(emitted);
    }
  }
  return <>
    <button type="button" onClick={() => { void write(); }} disabled={status === 'Writing'}>Write local workbook</button>
    <button type="button" id="cancel-workbook-writer" onClick={() => current.current?.abort()} disabled={status !== 'Writing'}>Cancel workbook</button>
    <output aria-label="Workbook writer status">{status}</output>
    <output aria-label="Workbook rows read">{written}</output>
  </>;
}
