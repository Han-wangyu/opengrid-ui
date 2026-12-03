import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createColumnEngine } from '../../packages/core/dist/engine.js';
import { createWasmEngine, createWasmSorter } from '../../packages/engine-wasm/dist/index.js';

const dataset = {
  rowIds: ['a', 'b', 'c', 'd', 'e', 'f'],
  columns: {
    score: new Float64Array([NaN, -2, 10, -0, +0, -2]),
    region: ['north', 'south', 'north', 'south', 'south', 'north'],
  },
  length: 6,
  schemaVersion: 1,
};

async function cases(create) {
  const engine = await create();
  try {
    await assert.rejects(engine.view('bad', {}), /Reset a dataset/);
    await engine.reset(dataset);
    await engine.view('all', {});
    const results = [];
    const pull = (id, revision, start = 0) => engine.window({
      viewId: id, revision, rowRange: [start, 7], columnIds: ['score', 'region'],
    });
    results.push(await pull('all', 0, 2));
    for (const desc of [false, true]) {
      await engine.view('sorted', { sort: [{ id: 'score', desc }] });
      results.push(await pull('sorted', 0));
    }
    await engine.view('numeric', { filters: [{ id: 'score', values: [-2, NaN, 0] }, { id: 'region', values: ['south'] }], sort: [{ id: 'score' }] });
    results.push(await pull('numeric', 0));
    await engine.view('empty', { filters: [{ id: 'score', values: [] }] });
    results.push(await pull('empty', 0));
    const plan = { sort: [{ id: 'score', desc: false }], filters: [{ id: 'region', values: ['south'] }] };
    await engine.view('south', plan);
    results.push(await pull('south', 0));
    const selection = {
      viewId: 'south', revision: 0, ranges: [
        { rowRange: [0, 2], columnIds: ['score', 'region'] },
        { rowRange: [1, 7], columnIds: ['score'] },
      ],
    };
    results.push(await engine.summarize(selection));
    const edit = { txId: 'paste', baseRevision: 0, schemaVersion: 1, mode: 'columnar-patch', changes: [
      { columnId: 'score', rowIds: ['d', 'e'], values: [42, 31] },
    ] };
    const ack = await engine.edit(edit);
    assert.deepEqual(await engine.edit(edit), ack);
    await assert.rejects(engine.edit({ ...edit, txId: 'stale' }), /Revision conflict/);
    await assert.rejects(pull('south', 0), /Revision conflict/);
    await assert.rejects(engine.summarize(selection), /Revision conflict/);
    results.push(ack, await pull('south', 1));
    results.push(await engine.summarize({ ...selection, revision: 1 }));
    await engine.edit({ txId: 'undo', baseRevision: 1, schemaVersion: 1, mode: 'cells', changes: ack.inverse });
    results.push(await pull('south', 2));
    await engine.reset(dataset);
    await engine.view('south', plan);
    results.push(await pull('south', 0));
    return results;
  } finally {
    engine.dispose();
  }
}

export async function engineContract() {
  const artifact = await readFile(new URL('../../packages/engine-wasm/dist/opengrid.wasm', import.meta.url));
  const gzipBytes = gzipSync(artifact).length;
  assert(gzipBytes < 250_000, `WASM is ${gzipBytes} gzip bytes`);
  const js = await cases(createColumnEngine);
  const bytes = new Uint8Array(artifact).buffer;
  const wasm = await cases(() => createWasmEngine(createColumnEngine, { bytes }));
  const native = await createWasmSorter({ bytes });
  assert.deepEqual(native.aggregate(new Float64Array([1, 5, NaN, 2]), new Uint32Array([1, 0, 0, 1]), 3), [
    { count: 1, min: 5, max: 5, sum: 5 }, { count: 2, min: 1, max: 2, sum: 3 }, { count: 0, min: null, max: null, sum: 0 },
  ]);
  assert.deepEqual(native.aggregate(Float64Array.of(0, -0, -0, 0), Uint32Array.of(0, 0, 1, 1), 2), [
    { count: 2, min: -0, max: 0, sum: 0 }, { count: 2, min: -0, max: 0, sum: 0 },
  ]);
  native.clear();
  assert.deepEqual(wasm, js);
  return [{ cases: js.length, wasmGzipBytes: gzipBytes, wasmRawBytes: artifact.length }];
}
