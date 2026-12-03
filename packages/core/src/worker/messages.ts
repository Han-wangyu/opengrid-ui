import type { ComputeView, Dataset, EditAck, EditBatch, EngineEnvelope, ViewportQuery, ViewportWindow, ViewResult } from '../engine/protocol';

export type WorkerCommand =
  | { kind: 'reset'; dataset: Dataset }
  | { kind: 'view'; id: string; options: ComputeView }
  | { kind: 'window'; query: ViewportQuery }
  | { kind: 'edit'; batch: EditBatch };

export type WorkerResult =
  | { kind: 'reset' }
  | { kind: 'view'; value: ViewResult }
  | { kind: 'window'; value: ViewportWindow }
  | { kind: 'edit'; value: EditAck }
  | { kind: 'error'; message: string };

export type WorkerRequest = EngineEnvelope<WorkerCommand>;
export type WorkerReply = EngineEnvelope<WorkerResult>;
