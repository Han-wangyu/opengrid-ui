import { describe, expect, it, vi } from 'vitest';
import { BatchEditController } from './batch-controller';

const TOKENS = {
  started: 'batch-started',
  stopped: 'batch-stopped',
  editorStarted: 'cell-editor-started',
  editorStopped: 'cell-editor-stopped',
  valueChanged: 'cell-value-changed',
};

function harness() {
  const emit = vi.fn();
  const controller = new BatchEditController({
    tokens: TOKENS,
    emit,
    api: 'api',
    context: () => 'ctx',
  });
  return { controller, emit };
}

// probe16: a row missing the edited field has a runtime value of undefined,
// distinct from an explicit null. A session-end stop must preserve that
// distinction through own-enumerable oldValue keys on the emitted payload.
describe('BatchEditController missing-field session-end payload (probe16)', () => {
  it('keeps an own-undefined oldValue on teardown, distinct from a null baseline', () => {
    const { controller, emit } = harness();
    controller.notifyEditorStopped(
      { row: {}, rowIndex: 0, columnId: 'note', value: undefined },
      'session-end',
      undefined,
      undefined,
    );
    const payload = emit.mock.calls[0]![1] as Record<string, unknown>;
    expect(payload).toMatchObject({ type: TOKENS.editorStopped, valueChanged: false });
    expect(Object.prototype.hasOwnProperty.call(payload, 'oldValue')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(payload, 'newValue')).toBe(true);
    expect(payload.oldValue).toBeUndefined();
    expect(payload.newValue).toBeUndefined();
    expect(payload.value).toBeUndefined();

    // Control: an explicit null baseline surfaces as null, never undefined.
    controller.notifyEditorStopped(
      { row: {}, rowIndex: 1, columnId: 'note', value: null },
      'session-end',
      undefined,
      null,
    );
    const nullPayload = emit.mock.calls[1]![1] as Record<string, unknown>;
    expect(nullPayload.oldValue).toBeNull();
    expect(nullPayload.value).toBeNull();
    expect(Object.is(nullPayload.oldValue, payload.oldValue)).toBe(false);
  });
});
