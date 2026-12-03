import { createColumnEngine } from '@opengrid-ui/core/engine';
import { startComputeWorker } from '@opengrid-ui/core/worker-host';
import { createWasmEngine } from '@opengrid-ui/engine-wasm';

startComputeWorker(createWasmEngine(createColumnEngine));
