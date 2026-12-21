import { describe, expect, it, vi } from 'vitest';
import { applyStateRule, type OgStateApplier } from './column-state-apply';

function setup(ids: string[] = ['a', 'b', 'c'], order: string[] = ids) {
  const applySorts = vi.fn();
  const resolveField = vi.fn();
  const applyOrder = vi.fn();
  const applyPins = vi.fn();
  const setVisible = vi.fn();
  const setWidths = vi.fn();
  const applier: OgStateApplier = {
    has: id => ids.includes(id),
    resolveField,
    getLeafIds: () => ids,
    getOrder: () => order,
    setVisibility: setVisible,
    applyPins,
    setWidths,
    setSort: vi.fn(),
    applySorts,
    applyOrder,
  };
  return { applier, resolveField, applySorts, applyOrder, applyPins, setVisible, setWidths };
}

describe('applyStateRule batching', () => {
  it('orders visibility updates by current column order rather than request order', () => {
    const { applier, setVisible } = setup(['a', 'b', 'c'], ['c', 'b', 'a']);
    applyStateRule(applier, { entries: [
      { id: 'a', hidden: true }, { id: 'c', hidden: true },
    ] });
    expect(setVisible).toHaveBeenCalledWith([
      { id: 'c', visible: false }, { id: 'a', visible: false },
    ], 'api', true, false);
  });

  it('orders visibility updates by the final applyOrder sequence before mutating order', () => {
    const { applier, setVisible, applyOrder } = setup(['a', 'b', 'c'], ['a', 'b', 'c']);
    applyStateRule(applier, {
      applyOrder: true,
      entries: [
        { id: 'c', hidden: true }, { id: 'b', hidden: false }, { id: 'a', hidden: true },
      ],
    });
    expect(setVisible).toHaveBeenCalledWith([
      { id: 'c', visible: false }, { id: 'b', visible: true }, { id: 'a', visible: false },
    ], 'api', true, false);
    expect(setVisible.mock.invocationCallOrder[0]).toBeLessThan(applyOrder.mock.invocationCallOrder[0]!);
  });

  it('passes all explicit indexes to one stable sort-model update', () => {
    const { applier, applySorts } = setup();
    applyStateRule(applier, {
      entries: [
        { id: 'a', sort: 'asc', sortIndex: 1 },
        { id: 'b', sort: 'desc', sortIndex: 0 },
      ],
    });
    expect(applySorts).toHaveBeenCalledTimes(1);
    expect(applySorts).toHaveBeenCalledWith([
      { id: 'a', sort: 'asc', sortIndex: 1 },
      { id: 'b', sort: 'desc', sortIndex: 0 },
    ]);
  });

  it('includes clears and active sorts in the same batch', () => {
    const { applier, applySorts } = setup();
    applyStateRule(applier, {
      entries: [
        { id: 'a', sort: 'asc', sortIndex: 1 },
        { id: 'b', sort: null },
        { id: 'c', sort: 'desc', sortIndex: 0 },
      ],
    });
    expect(applySorts).toHaveBeenCalledWith([
      { id: 'a', sort: 'asc', sortIndex: 1 },
      { id: 'b', sort: null, sortIndex: undefined },
      { id: 'c', sort: 'desc', sortIndex: 0 },
    ]);
  });

  it('keeps absent indexes undefined for the merge rule', () => {
    const { applier, applySorts } = setup();
    applyStateRule(applier, {
      entries: [{ id: 'a', sort: 'asc' }, { id: 'b', sort: 'desc', sortIndex: 0 }],
    });
    expect(applySorts).toHaveBeenCalledWith([
      { id: 'a', sort: 'asc', sortIndex: undefined },
      { id: 'b', sort: 'desc', sortIndex: 0 },
    ]);
  });

  it('collects sortIndex-only updates for active columns', () => {
    const { applier, applySorts } = setup();
    applyStateRule(applier, {
      entries: [{ id: 'a', sortIndex: 7 }, { id: 'b', sortIndex: 1 }],
    });
    expect(applySorts).toHaveBeenCalledWith([
      { id: 'a', sort: undefined, sortIndex: 7 },
      { id: 'b', sort: undefined, sortIndex: 1 },
    ]);
  });

  it('uses the last contradictory visibility value in request order', () => {
    const { applier, setVisible } = setup();
    applyStateRule(applier, {
      entries: [
        { id: 'a', hidden: true },
        { id: 'a', hidden: false },
        { id: 'b', hidden: false },
        { id: 'b', hidden: true },
      ],
    });
    expect(setVisible.mock.calls).toEqual([[
      [{ id: 'a', visible: true }, { id: 'b', visible: false }], 'api', true, false,
    ]]);
  });

  it('passes repeated entry pin updates in request order', () => {
    const { applier, applyPins } = setup();
    applyStateRule(applier, {
      entries: [
        { id: 'a', pin: 'left' },
        { id: 'a', pin: null },
        { id: 'b', pin: 'right' },
      ],
    });
    expect(applyPins).toHaveBeenCalledTimes(1);
    expect(applyPins).toHaveBeenCalledWith([
      { keys: ['a'], pin: 'left' },
      { keys: ['a'], pin: null },
      { keys: ['b'], pin: 'right' },
    ]);
  });

  it('applies the requested order before automatic sort allocation', () => {
    const { applier, applySorts, applyOrder } = setup();
    applyStateRule(applier, {
      entries: [{ id: 'a', sort: 'asc' }, { id: 'b', sort: 'desc' }],
      applyOrder: true,
    });
    expect(applyOrder.mock.calls).toEqual([[['a', 'b']]]);
    expect(Math.max(...applyOrder.mock.invocationCallOrder))
      .toBeLessThan(applySorts.mock.invocationCallOrder[0]!);
  });

  it('applies state kinds in the observed resize-pin-visibility-order-sort sequence', () => {
    const refs = setup();
    applyStateRule(refs.applier, {
      entries: [{ id: 'a', hidden: true, pin: 'left', width: 101, sort: 'asc' }],
      applyOrder: true,
    });
    const calls = [
      refs.setWidths,
      refs.applyPins,
      refs.setVisible,
      refs.applyOrder,
      refs.applySorts,
    ].map(fn => fn.mock.invocationCallOrder[0]!);
    expect(calls).toEqual([...calls].sort((a, b) => a - b));
  });

  it('orders width and pin writes by model order and final applyOrder sequence', () => {
    const current = setup(['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd']);
    applyStateRule(current.applier, { entries: [
      { id: 'd', width: 140, pin: 'left' },
      { id: 'c', width: 130, pin: 'right' },
      { id: 'a', width: 120, pin: 'left' },
    ] });
    expect(current.setWidths.mock.calls[0]?.[0].map((entry: { id: string }) => entry.id))
      .toEqual(['a', 'c', 'd']);
    expect(current.applyPins.mock.calls[0]?.[0].map((entry: { keys: string[] }) => entry.keys[0]))
      .toEqual(['a', 'c', 'd']);

    const ordered = setup(['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd']);
    applyStateRule(ordered.applier, {
      applyOrder: true,
      entries: [{ id: 'd', width: 140, pin: 'left' }, { id: 'a', width: 120, pin: 'left' }],
    });
    expect(ordered.setWidths.mock.calls[0]?.[0].map((entry: { id: string }) => entry.id))
      .toEqual(['d', 'a']);
    expect(ordered.applyPins.mock.calls[0]?.[0].map((entry: { keys: string[] }) => entry.keys[0]))
      .toEqual(['d', 'a']);
  });

  it('applies default fields to every duplicate entry before later entries win', () => {
    const { applier, applySorts, applyPins, setVisible, setWidths } = setup();
    applyStateRule(applier, {
      entries: [{ id: 'a', sort: 'asc' }, { id: 'a', sort: 'desc' }],
      defaultState: { sort: null, sortIndex: 4, hidden: true, pin: 'right', width: 111 },
    });
    expect(applySorts).toHaveBeenCalledWith([
      { id: 'a', sort: 'asc', sortIndex: 4 },
      { id: 'a', sort: 'desc', sortIndex: 4 },
      { id: 'b', sort: null, sortIndex: 4 },
      { id: 'c', sort: null, sortIndex: 4 },
    ]);
    expect(setVisible.mock.calls).toEqual([[
      [
        { id: 'a', visible: false },
        { id: 'b', visible: false },
        { id: 'c', visible: false },
      ],
      'api', true, false,
    ]]);
    expect(applyPins).toHaveBeenCalledWith([
      { keys: ['a'], pin: 'right' },
      { keys: ['a'], pin: 'right' },
      { keys: ['b'], pin: 'right' },
      { keys: ['c'], pin: 'right' },
    ]);
    expect(setWidths).toHaveBeenCalledWith([
      { id: 'a', width: 111 }, { id: 'a', width: 111 },
      { id: 'b', width: 111 }, { id: 'c', width: 111 },
    ]);
  });

  it('applies defaults when state is omitted', () => {
    const { applier, applySorts } = setup();
    applyStateRule(applier, { defaultState: { sort: null } });
    expect(applySorts).toHaveBeenCalledWith([
      { id: 'a', sort: null, sortIndex: undefined },
      { id: 'b', sort: null, sortIndex: undefined },
      { id: 'c', sort: null, sortIndex: undefined },
    ]);
  });

  it('returns false for unknown ids while still applying known defaults', () => {
    const { applier, resolveField, applySorts } = setup();
    const result = applyStateRule(applier, {
      entries: [{ id: 'missing', sort: 'desc' }],
      defaultState: { sort: null },
    });
    expect(result).toBe(false);
    expect(resolveField).toHaveBeenCalledWith('missing');
    expect(applySorts).toHaveBeenCalledWith([
      { id: 'a', sort: null, sortIndex: undefined },
      { id: 'b', sort: null, sortIndex: undefined },
      { id: 'c', sort: null, sortIndex: undefined },
    ]);
  });

  it('does not let an explicit null width restore defaultState', () => {
    const { applier, setWidths } = setup();
    applyStateRule(applier, {
      entries: [{ id: 'a', width: 170 }, { id: 'a', width: null }],
      defaultState: { width: 222 },
    });
    expect(setWidths).toHaveBeenCalledWith([
      { id: 'a', width: 170 }, { id: 'b', width: 222 }, { id: 'c', width: 222 },
    ]);

    const nullOnly = setup();
    applyStateRule(nullOnly.applier, {
      entries: [{ id: 'a', width: null }],
      defaultState: { width: 222 },
    });
    expect(nullOnly.setWidths).toHaveBeenCalledWith([
      { id: 'b', width: 222 }, { id: 'c', width: 222 },
    ]);
  });

  it('returns false for dropped nullish ids while applying valid entries and defaults', () => {
    const { applier, setWidths, applyOrder } = setup(['123', 'a', 'b']);
    const result = applyStateRule(applier, {
      hasInvalidId: true,
      applyOrder: true,
      entries: [{ id: '123', width: 203 }],
      defaultState: { width: 222 },
    });
    expect(result).toBe(false);
    expect(setWidths).toHaveBeenCalledWith([
      { id: '123', width: 203 },
      { id: 'a', width: 222 },
      { id: 'b', width: 222 },
    ]);
    expect(applyOrder).toHaveBeenCalledWith(['123']);
  });
});
