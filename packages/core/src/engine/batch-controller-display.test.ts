import { describe, expect, it, vi } from 'vitest';
import { BatchEditController } from './batch-controller';
import type { CellValue } from './protocol';

const TOKENS = {
  started: 'batch-started',
  stopped: 'batch-stopped',
  editorStarted: 'cell-editor-started',
  editorStopped: 'cell-editor-stopped',
  valueChanged: 'cell-value-changed',
};

function controller() {
  const emit = vi.fn();
  const ctl = new BatchEditController({
    tokens: TOKENS,
    emit,
    api: 'api',
    context: () => 'ctx',
  });
  const payload = (): Record<string, unknown> => emit.mock.calls[0]![1] as Record<string, unknown>;
  return { ctl, emit, payload };
}

const ref = (value: CellValue | undefined) => ({ row: {}, rowIndex: 0, columnId: 'a', value });

describe('BatchEditController cancel/retarget display channel (probe20 empty box)', () => {
  it('cancel on an emptied numeric box reverts value to the opened value, newValue own-undefined', () => {
    const { ctl, payload } = controller();
    ctl.notifyEditorStopped(ref(10), 'cancel', undefined, 10, 10);
    const p = payload();
    expect(p).toMatchObject({ value: 10, oldValue: 10, valueChanged: false });
    expect(Object.prototype.hasOwnProperty.call(p, 'newValue')).toBe(true);
    expect(p.newValue).toBeUndefined();
  });

  it('retarget on an emptied numeric box reports value 10 but an own-undefined newValue', () => {
    const { ctl, payload } = controller();
    ctl.notifyEditorStopped(ref(10), 'retarget', undefined, 10, 10);
    const p = payload();
    expect(p).toMatchObject({ value: 10, oldValue: 10, valueChanged: false });
    expect(Object.prototype.hasOwnProperty.call(p, 'newValue')).toBe(true);
    expect(p.newValue).toBeUndefined();
  });

  it('an explicit-null opened value survives as value on an emptied box (? does not fall through)', () => {
    const { ctl, payload } = controller();
    ctl.notifyEditorStopped(ref(null), 'cancel', undefined, null, null);
    const p = payload();
    expect(p).toMatchObject({ value: null, oldValue: null, valueChanged: false });
    expect(p.newValue).toBeUndefined();
  });

  it('a missing field emptied box reports own-undefined value and newValue', () => {
    const { ctl, payload } = controller();
    ctl.notifyEditorStopped(ref(undefined), 'cancel', undefined, undefined, undefined);
    const p = payload();
    expect(Object.prototype.hasOwnProperty.call(p, 'value')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(p, 'newValue')).toBe(true);
    expect(p.value).toBeUndefined();
    expect(p.newValue).toBeUndefined();
    expect(p.valueChanged).toBe(false);
  });

  it('non-empty retarget keeps the coerced text in both value and newValue', () => {
    const { ctl, payload } = controller();
    ctl.notifyEditorStopped(ref('Ada'), 'retarget', 'zzz', 'Ada', 'zzz');
    expect(payload()).toMatchObject({ value: 'zzz', newValue: 'zzz', oldValue: 'Ada', valueChanged: false });
  });

  it('non-empty cancel reports the text in value with an own-undefined newValue', () => {
    const { ctl, payload } = controller();
    ctl.notifyEditorStopped(ref('Ada'), 'cancel', undefined, 'Ada', 'zzz');
    const p = payload();
    expect(p).toMatchObject({ value: 'zzz', oldValue: 'Ada', valueChanged: false });
    expect(p.newValue).toBeUndefined();
  });
});
