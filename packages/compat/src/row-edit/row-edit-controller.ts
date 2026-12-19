import { RowEditController, RowEditSession } from '@opengrid-ui/core';
import type { CompatGridApi, CompatGridOptions, EmitGridEvent } from '../types';

// One session plus its v37-dialect presenter. The session is a long-lived
// grid resource: destroy resets it silently, mirroring the batch teardown.
export interface RowEditBridge {
  session: RowEditSession;
  controller: RowEditController;
}

interface RowEditControllerDeps {
  api: CompatGridApi;
  options(): CompatGridOptions;
  // Production wiring supplies the deferred-bus proxy bag; direct construction
  // falls back to reading the option keys off the live options object.
  optionEvents?(): Record<string, unknown>;
  emit: EmitGridEvent;
}

// Configures the generic core presenter with the v37 event tokens and option
// callback key names. Placement and field-gated mutation use core defaults
// because the compat row objects carry the generic field shape.
export function createRowEditBridge(deps: RowEditControllerDeps): RowEditBridge {
  const session = new RowEditSession();
  const controller = new RowEditController({
    tokens: {
      rowStarted: 'rowEditingStarted',
      rowStopped: 'rowEditingStopped',
      cellStarted: 'cellEditingStarted',
      cellStopped: 'cellEditingStopped',
      cellValueChanged: 'cellValueChanged',
      rowValueChanged: 'rowValueChanged',
    },
    emit: deps.emit,
    optionEvents: deps.optionEvents ?? (() => deps.options()),
    api: deps.api,
    context: () => deps.options().context,
  });
  return { session, controller };
}
