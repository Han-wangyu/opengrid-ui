import type { ComputeView, Dataset, EditAck, EditBatch, EngineEnvelope, RangeStats,
  SelectionSummaryQuery, ViewportQuery, ViewportWindow, ViewResult } from '../engine/protocol';

export type WorkerCommand =
  | { kind: 'reset'; dataset: Dataset }
  | { kind: 'view'; id: string; options: ComputeView }
  | { kind: 'window'; query: ViewportQuery }
  | { kind: 'summarize'; query: SelectionSummaryQuery }
  | { kind: 'edit'; batch: EditBatch };

export type WorkerResult =
  | { kind: 'reset' }
  | { kind: 'view'; value: ViewResult }
  | { kind: 'window'; value: ViewportWindow }
  | { kind: 'summarize'; value: RangeStats }
  | { kind: 'edit'; value: EditAck }
  | { kind: 'error'; message: string; supersededView?: true };

export type WorkerRequest = EngineEnvelope<WorkerCommand>;
export type WorkerReply = EngineEnvelope<WorkerResult>;
