import { useEffect, useRef, useState } from 'react';
import type { ExportSnapshot, ProGridProps } from '../react/types';
import { runWorkbookExport } from './export';

export function useWorkbookExport<T>({ exportXlsx, openExportSnapshot }: Pick<ProGridProps<T>, 'exportXlsx' | 'openExportSnapshot'>) {
  const current = useRef<AbortController>();
  const [status, setStatus] = useState<'idle' | 'running' | 'failed'>('idle');
  useEffect(() => () => {
    current.current?.abort();
    current.current = undefined;
  }, []);

  async function start(snapshot: ExportSnapshot<T>) {
    if (!exportXlsx || current.current) return;
    const job = new AbortController();
    current.current = job;
    setStatus('running');
    let failed = false;
    try {
      await runWorkbookExport(snapshot, openExportSnapshot, exportXlsx, job.signal);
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

  return {
    start: exportXlsx ? start : undefined,
    cancel: openExportSnapshot ? cancel : undefined,
    status,
  };
}
