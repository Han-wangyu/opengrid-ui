export function waitForWork<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
  });
}

export async function* iterableChunks<T>(input: AsyncIterable<T>, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const iterator = input[Symbol.asyncIterator]();
  let done = false;
  let cleanup: Promise<unknown> | undefined;
  function close() {
    if (iterator.return) cleanup ??= Promise.resolve().then(() => iterator.return?.()).catch(() => {});
    return cleanup;
  }
  const abort = () => { void close(); };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    while (true) {
      signal?.throwIfAborted();
      const next = await waitForWork(iterator.next(), signal);
      done = !!next.done;
      signal?.throwIfAborted();
      if (next.done) return;
      yield next.value;
    }
  } finally {
    signal?.removeEventListener('abort', abort);
    const closing = done ? undefined : close();
    if (closing) await waitForWork(closing, signal).catch(() => {});
  }
}

export async function* streamChunks<T>(input: ReadableStream<T>, signal?: AbortSignal) {
  const reader = input.getReader();
  let done = false;
  let cleanup: Promise<void> | undefined;
  function close() {
    if (!cleanup) {
      cleanup = reader.cancel(signal?.reason).catch(() => {});
      reader.releaseLock();
    }
    return cleanup;
  }
  const abort = () => { void close(); };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    while (true) {
      signal?.throwIfAborted();
      const next = await waitForWork(reader.read(), signal);
      done = next.done;
      signal?.throwIfAborted();
      if (next.done) return;
      yield next.value;
    }
  } finally {
    signal?.removeEventListener('abort', abort);
    if (done && !cleanup) reader.releaseLock();
    else await waitForWork(close(), signal).catch(() => {});
  }
}

export function timeSlice() {
  let started = performance.now();
  return () => {
    if (performance.now() - started < 8) return;
    return new Promise<void>(resolve => setTimeout(() => {
      started = performance.now();
      resolve();
    }, 0));
  };
}
