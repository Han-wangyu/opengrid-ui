export interface CSVOptions { delimiter?: string; signal?: AbortSignal }

async function* source(input: Blob | ReadableStream<Uint8Array> | AsyncIterable<Uint8Array>) {
  const stream = input instanceof Blob ? input.stream() : input;
  if ('getReader' in stream) {
    const reader = stream.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        yield value;
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
  } else {
    yield* stream;
  }
}

export async function* readCSV(input: Blob | ReadableStream<Uint8Array> | AsyncIterable<Uint8Array>, options: CSVOptions = {}) {
  const delimiter = options.delimiter ?? ',';
  if (delimiter.length !== 1 || /["\r\n]/.test(delimiter)) throw new Error('Choose a single CSV delimiter');
  const decoder = new TextDecoder();
  let quoted = false;
  let seenQuote = false;
  let skipLF = false;
  let field = '';
  let row: string[] = [];
  function* read(text: string) {
    for (const char of text) {
      if (skipLF) {
        skipLF = false;
        if (char === '\n') continue;
      }
      if (quoted) {
        if (seenQuote) {
          seenQuote = false;
          if (char === '"') { field += '"'; continue; }
          quoted = false;
        } else {
          if (char === '"') seenQuote = true;
          else field += char;
          continue;
        }
      }
      if (char === '"') {
        if (field.length) throw new Error('Unexpected quote inside a CSV field');
        quoted = true;
      } else if (char === delimiter) {
        row.push(field);
        field = '';
      } else if (char === '\n' || char === '\r') {
        yield [...row, field];
        row = [];
        field = '';
        skipLF = char === '\r';
      } else {
        field += char;
      }
    }
  }
  for await (const bytes of source(input)) {
    if (options.signal?.aborted) throw options.signal.reason;
    yield* read(decoder.decode(bytes, { stream: true }));
  }
  yield* read(decoder.decode());
  if (quoted && !seenQuote) throw new Error('Unclosed quoted CSV field');
  if (field.length || row.length || seenQuote) yield [...row, field];
}
