import { iterableChunks, streamChunks, timeSlice } from './stream';

export interface CSVOptions { delimiter?: string; signal?: AbortSignal }

const chunkSize = 64 * 1024;

export async function* readCSV(input: Blob | ReadableStream<Uint8Array> | AsyncIterable<Uint8Array>, options: CSVOptions = {}) {
  const { signal } = options;
  signal?.throwIfAborted();
  const delimiter = options.delimiter ?? ',';
  if (delimiter.length !== 1 || /["\r\n]/.test(delimiter)) throw new Error('Choose a single CSV delimiter');
  const decoder = new TextDecoder();
  const pause = timeSlice();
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
          if (char !== delimiter && char !== '\n' && char !== '\r') throw new Error('Unexpected character after a quoted CSV field');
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
        signal?.throwIfAborted();
        yield [...row, field];
        row = [];
        field = '';
        skipLF = char === '\r';
      } else {
        field += char;
      }
    }
  }
  const stream = input instanceof Blob ? input.stream() : input;
  const chunks = 'getReader' in stream ? streamChunks(stream, signal) : iterableChunks(stream, signal);
  for await (const bytes of chunks) {
    for (let start = 0; start < bytes.length; start += chunkSize) {
      const turn = pause();
      if (turn) await turn;
      signal?.throwIfAborted();
      yield* read(decoder.decode(bytes.subarray(start, start + chunkSize), { stream: true }));
    }
  }
  signal?.throwIfAborted();
  yield* read(decoder.decode());
  if (quoted && !seenQuote) throw new Error('Unclosed quoted CSV field');
  if (field.length || row.length || seenQuote) yield [...row, field];
}
