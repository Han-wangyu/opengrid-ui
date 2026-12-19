import { describe, expect, it, vi } from 'vitest';
import { DeferredEventBus } from './deferred-event-bus';

// One macrotask turn: the bus flushes on a bare setTimeout(0), so awaiting a
// timer queued after the dispatch resolves once the flush has run. Reentrant
// dispatches schedule a second batch and need a second tick.
const tick = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

function harness(syncEventTypes: readonly string[] = []) {
  let destroyed = false;
  const onError = vi.fn();
  const bus = new DeferredEventBus(
    () => destroyed,
    new Set(syncEventTypes),
    onError,
  );
  return {
    bus,
    onError,
    destroy: () => { destroyed = true; },
    isDestroyed: () => destroyed,
  };
}

describe('DeferredEventBus deferred delivery', () => {
  it('never runs listeners on the dispatching stack and flushes FIFO in one batch', async () => {
    const { bus } = harness();
    const order: string[] = [];
    bus.add('evt', () => order.push('first'));
    bus.add('evt', () => order.push('second'));
    expect(bus.dispatch('evt', { id: 1 })).toBe(true);
    expect(order).toEqual([]);
    const marker = vi.fn(() => order.push('marker'));
    setTimeout(marker, 0);
    await tick();
    expect(order).toEqual(['first', 'second', 'marker']);
  });

  it('keeps a snapshot that remove() cannot unqueue before the flush', async () => {
    const { bus } = harness();
    const listener = vi.fn();
    bus.add('evt', listener);
    bus.dispatch('evt', null);
    bus.remove('evt', listener);
    await tick();
    expect(listener).toHaveBeenCalledOnce();
    // The removal still affects later dispatches.
    bus.dispatch('evt', null);
    await tick();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('delivers every snapshotted listener when an earlier one destroys the grid', async () => {
    const { bus, destroy } = harness();
    const second = vi.fn();
    const first = vi.fn(() => destroy());
    bus.add('evt', first);
    bus.add('evt', second);
    bus.dispatch('evt', null);
    await tick();
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
  });

  it('schedules a second batch for a reentrant dispatch from inside a flush', async () => {
    const { bus } = harness();
    const calls: number[] = [];
    bus.add('evt', () => {
      calls.push(1);
      if (calls.length === 1) bus.dispatch('evt', null);
    });
    bus.dispatch('evt', null);
    await tick();
    expect(calls).toEqual([1]);
    await tick();
    expect(calls).toEqual([1, 1]);
  });
});

describe('DeferredEventBus synchronous event types', () => {
  it('delivers sync types immediately on the dispatching stack', () => {
    const { bus } = harness(['syncEvt']);
    const listener = vi.fn();
    bus.add('syncEvt', listener);
    bus.dispatch('syncEvt', 'now');
    expect(listener).toHaveBeenCalledWith('now');
  });

  it('still reports true and stays quiet without listeners', () => {
    const { bus } = harness(['syncEvt']);
    expect(bus.dispatch('syncEvt', null)).toBe(true);
    expect(bus.dispatch('deferred', null)).toBe(true);
  });
});

describe('DeferredEventBus destroy liveness', () => {
  it('drains direct entries queued before destroy, then refuses every new delivery', async () => {
    const { bus, destroy, isDestroyed } = harness();
    const listener = vi.fn();
    bus.add('evt', listener);
    bus.dispatch('evt', 'queued');
    destroy();
    expect(isDestroyed()).toBe(true);
    await tick();
    expect(listener).toHaveBeenCalledWith('queued');
    expect(bus.dispatch('evt', 'later')).toBe(false);
    bus.add('evt', vi.fn());
    bus.enqueueOption(() => vi.fn(), null);
    await tick();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('gates option entries on liveness at flush time', async () => {
    const { bus, destroy } = harness();
    const optionListener = vi.fn();
    bus.enqueueOption(() => optionListener, null);
    destroy();
    await tick();
    expect(optionListener).not.toHaveBeenCalled();
    bus.enqueueOption(() => optionListener, null);
    await tick();
    expect(optionListener).not.toHaveBeenCalled();
  });

  it('resolves the option handler at flush time and skips non-callable values', async () => {
    const { bus } = harness();
    const calls: string[] = [];
    let live: unknown = () => calls.push('v1');
    const payload = { id: 9 };
    bus.enqueueOption(() => live, payload);
    live = () => calls.push('v2');
    await tick();
    expect(calls).toEqual(['v2']);
    bus.enqueueOption(() => live, payload);
    live = undefined;
    await tick();
    expect(calls).toEqual(['v2']);
  });
});

describe('DeferredEventBus listener failure isolation', () => {
  it('reports one throwing listener through onError and still drains the rest', async () => {
    const { bus, onError } = harness();
    const failure = new Error('boom-bus');
    const later = vi.fn();
    bus.add('evt', () => { throw failure; });
    bus.add('evt', later);
    bus.dispatch('evt', 'p');
    await tick();
    expect(onError).toHaveBeenCalledWith(failure);
    expect(later).toHaveBeenCalledWith('p');
  });
});
