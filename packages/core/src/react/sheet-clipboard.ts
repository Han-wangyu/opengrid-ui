import { useEffect, useRef } from 'react';

type CollectText = (signal: AbortSignal) => Promise<string[]>;

async function writeClipboard(collect: CollectText, signal: AbortSignal) {
  const clipboard = navigator.clipboard;
  if (!clipboard) throw new Error('Clipboard access is unavailable');
  const chunks = collect(signal);
  if (typeof ClipboardItem === 'function' && typeof clipboard.write === 'function') {
    const text = chunks.then(parts => {
      signal.throwIfAborted();
      return new Blob(parts, { type: 'text/plain' });
    });
    // The clipboard can refuse the write before consuming its data promise.
    void text.catch(() => {});
    await Promise.all([text, clipboard.write([new ClipboardItem({ 'text/plain': text })])]);
  } else {
    const parts = await chunks;
    signal.throwIfAborted();
    await clipboard.writeText(parts.join(''));
  }
}

export function useSheetClipboard(report: (error: unknown) => void) {
  const active = useRef<AbortController>();
  useEffect(() => () => active.current?.abort(), []);

  return (collect: CollectText) => {
    active.current?.abort();
    const copy = new AbortController();
    active.current = copy;
    void writeClipboard(collect, copy.signal).catch(error => {
      if (!copy.signal.aborted) report(error);
    }).finally(() => {
      copy.abort();
      if (active.current === copy) active.current = undefined;
    });
  };
}
