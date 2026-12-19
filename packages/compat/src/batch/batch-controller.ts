import { BatchEditController } from '@opengrid-ui/core';
import type { CompatGridApi, CompatGridOptions, EmitGridEvent } from '../types';
import type { CompatBatchMeta } from './batch-types';

interface BatchControllerDeps {
  api: CompatGridApi;
  options(): CompatGridOptions;
  // Production wiring supplies the deferred-bus proxy bag; direct construction
  // falls back to reading the option keys off the live options object.
  optionEvents?(): Record<string, unknown>;
  emit: EmitGridEvent;
}

// The dialect controller is a core presenter configured with v37 data: event
// type tokens, the option-callback key names, and the context accessor.
// Placement and field-gated mutation use core defaults because CompatBatchMeta
// carries the generic {row, rowIndex, rowPinned?, field?} shape. Destroy-time
// teardown is the inherited silent reset().
export type BatchController = BatchEditController<CompatBatchMeta>;

export function createBatchController(deps: BatchControllerDeps): BatchController {
  return new BatchEditController<CompatBatchMeta>({
    tokens: {
      started: 'batchEditingStarted',
      stopped: 'batchEditingStopped',
      editorStarted: 'cellEditingStarted',
      editorStopped: 'cellEditingStopped',
      valueChanged: 'cellValueChanged',
      startedOption: 'onBatchEditingStarted',
      stoppedOption: 'onBatchEditingStopped',
    },
    emit: deps.emit,
    optionEvents: deps.optionEvents ?? (() => deps.options()),
    api: deps.api,
    context: () => deps.options().context,
  });
}
