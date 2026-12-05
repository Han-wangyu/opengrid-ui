import { useEffect, useRef, useState } from 'react';
import type { GridRowSource } from '@opengrid-ui/core';
import type { ExportSnapshot, ProGridProps } from '../react/types';
import { captureGridSource, downloadCSV, runExport } from './export';

type ExportFormat = 'csv' | 'xlsx';
type ExportStatus = 'idle' | 'failed' | { format: ExportFormat; cancellable: boolean };

export function useGridExport<T>(
  { exportXlsx, openExportSnapshot }: Pick<ProGridProps<T>, 'exportXlsx' | 'openExportSnapshot'>,
  source: GridRowSource<T> | undefined,
) {
  const current = useRef<AbortController>();
  const [status, setStatus] = useState<ExportStatus>('idle');
  useEffect(() => () => {
    current.current?.abort();
    current.current = undefined;
  }, []);

  async function start(format: ExportFormat, snapshot: ExportSnapshot<T>, write: (view: ExportSnapshot<T>) => void | Promise<void>) {
    if (current.current) return;
    const job = new AbortController();
    current.current = job;
    const open = (format === 'xlsx' ? openExportSnapshot : undefined)
      ?? (source && (() => captureGridSource(source, snapshot.columns)));
    setStatus({ format, cancellable: !!open });
    let failed = false;
    try {
      await runExport(snapshot, open, write, job.signal);
    } catch {
      failed = !job.signal.aborted;
    }
    if (current.current === job) {
      current.current = undefined;
      setStatus(failed ? 'failed' : 'idle');
    }
  }

  function cancel() {
    const job = current.current;
    if (!job) return;
    current.current = undefined;
    setStatus('idle');
    job.abort();
  }

  const active = typeof status === 'object' ? status : undefined;
  return {
    exporting: active?.format,
    failed: status === 'failed',
    csv: active && (source || active.format === 'csv') ? undefined : (snapshot: ExportSnapshot<T>) => {
      if (source) return start('csv', snapshot, downloadCSV);
      return downloadCSV(snapshot);
    },
    xlsx: exportXlsx && ((snapshot: ExportSnapshot<T>) => start('xlsx', snapshot, exportXlsx)),
    cancel: active?.cancellable ? cancel : undefined,
  };
}
