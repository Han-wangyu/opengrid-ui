import { calculatePivot } from './worker/pivot-protocol';
import type { PivotReply, PivotRequest, ProjectedValues } from './worker/pivot-protocol';

const columns = new Map<string, ProjectedValues>();
self.addEventListener('message', ({ data }: MessageEvent<PivotRequest>) => {
  let reply: PivotReply;
  try {
    for (const [id, values] of data.columns) columns.set(id, values);
    reply = { id: data.id, ok: true, result: calculatePivot(data, columns) };
  } catch (error) {
    reply = { id: data.id, ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
});
