import type { ComputeEngine, NumericFilter, NumericSort } from '@opengrid-ui/core/engine';

interface WasmExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  og_allocate(words: number): number;
  og_release(pointer: number, words: number): void;
  og_sort_numeric(values: number, size: number, indices: number, count: number, desc: number): void;
  og_filter_numeric(values: number, size: number, indices: number, count: number, accepted: number, acceptedCount: number): number;
  og_aggregate_numeric(values: number, keys: number, length: number, output: number, groups: number): void;
}

export interface WasmOptions {
  locateFile?: (name: string) => URL | string;
  bytes?: ArrayBuffer;
}

export async function createWasmSorter(options: WasmOptions = {}) {
  const url = options.locateFile?.('opengrid.wasm') ?? new URL('./opengrid.wasm', import.meta.url);
  async function load(): Promise<ArrayBuffer> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load the OpenGrid WASM engine (${response.status})`);
    return response.arrayBuffer();
  }
  const module = await WebAssembly.instantiate(options.bytes ?? await load());
  const api = module.instance.exports as WasmExports;
  let columns = new WeakMap<Float64Array | Int32Array, number>();
  const allocations: { pointer: number; words: number }[] = [];
  let scratch = { pointer: 0, words: 0 };

  function allocate(words: number) {
    return { pointer: api.og_allocate(words), words };
  }

  function columnPointer(values: Float64Array | Int32Array, edits?: ReadonlyMap<number, number>) {
    let pointer = columns.get(values);
    if (pointer === undefined) {
      const buffer = allocate(values.length);
      pointer = buffer.pointer;
      columns.set(values, pointer);
      allocations.push(buffer);
      new Float64Array(api.memory.buffer, pointer, values.length).set(values);
    }
    if (edits?.size) {
      const column = new Float64Array(api.memory.buffer, pointer, values.length);
      for (const [slot, value] of edits) column[slot] = value;
    }
    return pointer;
  }

  function orderPointer(indices: Uint32Array) {
    const words = Math.ceil(indices.length / 2);
    if (scratch.words < words) {
      if (scratch.words) api.og_release(scratch.pointer, scratch.words);
      scratch = allocate(words);
    }
    new Uint32Array(api.memory.buffer, scratch.pointer, indices.length).set(indices);
    return scratch.pointer;
  }

  const sort: NumericSort = (indices, values, desc, edits) => {
    if (!indices.length) return indices;
    const pointer = columnPointer(values, edits);
    api.og_sort_numeric(pointer, values.length, orderPointer(indices), indices.length, Number(desc));
    return new Uint32Array(api.memory.buffer, scratch.pointer, indices.length).slice();
  };

  const filter: NumericFilter = (indices, values, accepted, edits) => {
    if (!indices.length || !accepted.length) return new Uint32Array();
    const pointer = columnPointer(values, edits);
    const targets = allocate(accepted.length);
    try {
      new Float64Array(api.memory.buffer, targets.pointer, accepted.length).set(accepted);
      const count = api.og_filter_numeric(pointer, values.length, orderPointer(indices), indices.length, targets.pointer, accepted.length);
      return new Uint32Array(api.memory.buffer, scratch.pointer, count).slice();
    } finally { api.og_release(targets.pointer, targets.words); }
  };

  function aggregate(values: Float64Array | Int32Array, keys: Uint32Array, groups: number) {
    if (values.length !== keys.length || !Number.isInteger(groups) || groups < 0 || keys.some(key => key >= groups)) {
      throw new Error('Invalid numeric group slots');
    }
    if (!groups || !values.length) return Array.from({ length: groups }, () => ({ count: 0, sum: 0, min: null, max: null }));
    const pointer = columnPointer(values);
    const output = allocate(groups * 4);
    try {
      api.og_aggregate_numeric(pointer, orderPointer(keys), values.length, output.pointer, groups);
      const results = new Float64Array(api.memory.buffer, output.pointer, groups * 4);
      return Array.from({ length: groups }, (_, index) => {
        const [count, sum, min, max] = results.subarray(index * 4, index * 4 + 4);
        return { count: count!, sum: sum!, min: count ? min! : null, max: count ? max! : null };
      });
    } finally { api.og_release(output.pointer, output.words); }
  }

  function clear() {
    for (const { pointer, words } of allocations) api.og_release(pointer, words);
    allocations.length = 0;
    columns = new WeakMap();
    if (scratch.words) api.og_release(scratch.pointer, scratch.words);
    scratch = { pointer: 0, words: 0 };
  }
  return { sort, filter, aggregate, clear };
}

export async function createWasmEngine(
  createEngine: (sort: NumericSort, filter: NumericFilter) => ComputeEngine,
  options?: WasmOptions,
): Promise<ComputeEngine> {
  const wasm = await createWasmSorter(options);
  const engine = createEngine(wasm.sort, wasm.filter);
  return {
    ...engine,
    async reset(dataset) { await engine.reset(dataset); wasm.clear(); },
    dispose() { engine.dispose(); wasm.clear(); },
  };
}
