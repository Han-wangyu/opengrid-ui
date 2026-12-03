import { createColumnEngine } from './engine/column-engine';
import { startComputeWorker } from './worker/host';

startComputeWorker(createColumnEngine());
