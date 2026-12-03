import { createLocalView } from './worker/local-view';
import type { LocalRequest } from './worker/protocol';

const query = createLocalView();
self.addEventListener('message', ({ data }: MessageEvent<LocalRequest>) => {
  self.postMessage(query(data));
});
