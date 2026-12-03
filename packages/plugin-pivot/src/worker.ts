import { createWasmSorter } from '@opengrid-ui/engine-wasm';
import { createNativePivot } from './worker/native-pivot';
import { calculatePivot, supportsNativePivot } from './worker/pivot-protocol';
import type { PivotReply, PivotRequest, ProjectedValues } from './worker/pivot-protocol';

const columns = new Map<string, ProjectedValues>();
let native: Promise<ReturnType<typeof createNativePivot> | undefined> | undefined;
let tail = Promise.resolve();

async function respond(data: PivotRequest) {
  let reply: PivotReply;
  try {
    for (const [id, values] of data.columns) columns.set(id, values);
    const eligible = typeof WebAssembly !== 'undefined' && supportsNativePivot(data);
    const aggregate = eligible ? await (native ??= createWasmSorter().then(createNativePivot, () => undefined)) : undefined;
    try {
      reply = { id: data.id, ok: true, backend: aggregate ? 'wasm' : 'js', result: calculatePivot(data, columns, aggregate) };
    } catch (error) {
      if (!aggregate || !(error instanceof WebAssembly.RuntimeError)) throw error;
      native = Promise.resolve(undefined);
      reply = { id: data.id, ok: true, backend: 'js', result: calculatePivot(data, columns) };
    }
  } catch (error) {
    reply = { id: data.id, ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
}

self.addEventListener('message', ({ data }: MessageEvent<PivotRequest>) => {
  tail = tail.then(() => respond(data));
});
