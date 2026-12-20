import type { BatchStartTarget, GridHandle } from '@opengrid-ui/core';
import type { FindEngine } from '../find/find-engine';
import type { CompatRow, EmitGridEvent } from '../types';

export interface FindApiBridge {
  engine(): FindEngine<CompatRow> | null;
  setGridOption(name: unknown, value: unknown): void;
  updateGridOptions(options: unknown): void;
  getGridOption(name: unknown): unknown;
}

export interface BatchApiBridge {
  start(): void;
  commit(): void;
  cancel(): void;
  isActive(): boolean;
}

export interface RowEditApiBridge {
  enabled(): boolean;
  start(target: BatchStartTarget): boolean;
  stop(cancel?: boolean): void;
  isActive(): boolean;
}

export interface ApiContext {
  readonly gridId: string;
  getHandle(): GridHandle<Record<string, unknown>> | null;
  destroy(): void;
  isDestroyed(): boolean;
  readonly registerEmitter?: (emit: EmitGridEvent) => void;
  // Receives the bus's option-channel enqueue: the resolver runs at flush time
  // against the live option map, so replacing or clearing an onXxx handler
  // before the timer fires changes what actually runs, and a destroy before
  // the timer drops the entry while already-queued api listeners still drain.
  readonly registerOptionEmitter?: (
    enqueue: (resolve: () => unknown, payload: unknown) => void,
  ) => void;
  readonly registerTeardown?: (fn: () => void) => void;
  readonly find?: FindApiBridge;
  readonly batch?: BatchApiBridge;
  readonly rowEdit?: RowEditApiBridge;
}
