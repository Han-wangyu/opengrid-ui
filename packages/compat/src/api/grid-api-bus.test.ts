import { describe, expect, it, vi } from 'vitest';
import { createGridApi, type ApiContext } from './grid-api';

function contextWith(handle: { scrollToRow: ReturnType<typeof vi.fn> } | null): ApiContext {
  let destroyed = false;
  return {
    id: 'grid-bus-test',
    getHandle: () => handle as never,
    reveal: (...args) => handle?.scrollToRow(...args),
    isDestroyed: () => destroyed,
    destroy: () => { destroyed = true; },
  };
}

// One macrotask turn: the bus flushes on a bare setTimeout(0), so awaiting a
// timer queued after the dispatch resolves once the flush has run. Reentrant
// dispatches schedule a second batch and need a second tick.
const tick = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

describe('createGridApi deferred event bus', () => {
  it('delivers the event contract on a deferred per-turn queue', async () => {
    const api = createGridApi(contextWith(null));
    const listener = vi.fn();
    const event = new Event('rowClicked');
    api.addEventListener?.('rowClicked', listener);
    api.dispatchEvent?.(event);
    // Listeners never run on the dispatching stack.
    expect(listener).not.toHaveBeenCalled();
    await tick();
    expect(listener).toHaveBeenCalledWith(event);
    api.removeEventListener?.('rowClicked', listener);
    api.dispatchEvent?.(event);
    await tick();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('batches same-turn dispatches into one flush in FIFO order', async () => {
    const api = createGridApi(contextWith(null));
    const order: string[] = [];
    const marker = vi.fn(() => order.push('marker'));
    api.addEventListener?.('rowClicked', (event: unknown) => order.push((event as Event).type));
    api.dispatchEvent?.(new Event('rowClicked'));
    api.dispatchEvent?.(new Event('rowClicked'));
    setTimeout(marker, 0);
    await tick();
    expect(order).toEqual(['rowClicked', 'rowClicked', 'marker']);
  });

  it('delivers registered grid events with their carrier props', async () => {
    let emit: ((type: string, props: Record<string, unknown>) => boolean) | undefined;
    const context: ApiContext = {
      ...contextWith(null),
      registerEmitter: (registered) => { emit = registered; },
    };
    const api = createGridApi(context);
    const listener = vi.fn();
    api.addEventListener?.('findChanged', listener);
    expect(emit).toBeDefined();
    const delivered = emit?.('findChanged', {
      type: 'findChanged',
      findSearchValue: 'al',
      totalMatches: 3,
      activeMatch: { numOverall: 1 },
    }) as boolean;
    expect(delivered).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    await tick();
    const event = listener.mock.calls[0]?.[0] as Event & Record<string, unknown>;
    expect(event.type).toBe('findChanged');
    expect(event.findSearchValue).toBe('al');
    expect(event.totalMatches).toBe(3);
    expect(event.activeMatch).toEqual({ numOverall: 1 });
  });

  it('drains events queued before destroy and stays silent afterwards', async () => {
    const teardowns: Array<() => void> = [];
    let destroyed = false;
    let emit: ((type: string, props: Record<string, unknown>) => boolean) | undefined;
    const context: ApiContext = {
      id: 'grid-teardown',
      getHandle: () => null,
      reveal: () => {},
      isDestroyed: () => destroyed,
      destroy: () => {
        destroyed = true;
        for (const teardown of teardowns) teardown();
      },
      registerEmitter: (registered) => { emit = registered; },
      registerTeardown: (fn) => teardowns.push(fn),
    };
    const api = createGridApi(context);
    const listener = vi.fn();
    api.addEventListener?.('findChanged', listener);
    const event = new Event('findChanged');
    api.dispatchEvent?.(event);
    api.destroy?.();
    // The snapshot survives destroy and still drains on the next timer turn,
    // with the grid already observable as destroyed.
    expect(listener).not.toHaveBeenCalled();
    await tick();
    expect(listener).toHaveBeenCalledOnce();
    expect(api.isDestroyed?.()).toBe(true);
    // Direct dispatch becomes a silent void no-op, late listeners are ignored,
    // and the registered emitter refuses every post-destroy delivery.
    expect(api.dispatchEvent?.(event)).toBeUndefined();
    api.addEventListener?.('findChanged', vi.fn());
    expect(emit?.('findChanged', { type: 'findChanged' })).toBe(false);
    await tick();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('delivers every snapshotted listener when an earlier one destroys the grid', async () => {
    const context = contextWith(null);
    const api = createGridApi(context);
    const secondListener = vi.fn(() => {
      expect(api.isDestroyed?.()).toBe(true);
    });
    const firstListener = vi.fn(() => api.destroy?.());
    api.addEventListener?.('findChanged', firstListener);
    api.addEventListener?.('findChanged', secondListener);
    api.dispatchEvent?.(new Event('findChanged'));
    expect(firstListener).not.toHaveBeenCalled();
    await tick();
    // Both entries were snapshotted at dispatch: the reentrant destroy flips
    // the flag but cannot remove the second entry from the batch.
    expect(firstListener).toHaveBeenCalledOnce();
    expect(secondListener).toHaveBeenCalledOnce();
    // A reentrant destroy call from inside the flush is a no-op.
    expect(() => api.destroy?.()).not.toThrow();
    expect(api.isDestroyed?.()).toBe(true);
  });

  it('cannot unqueue a snapshot by removing the listener before the flush', async () => {
    const api = createGridApi(contextWith(null));
    const listener = vi.fn();
    api.addEventListener?.('findChanged', listener);
    api.dispatchEvent?.(new Event('findChanged'));
    api.removeEventListener?.('findChanged', listener);
    await tick();
    expect(listener).toHaveBeenCalledOnce();
  });

  it('gates option-callback entries on liveness at flush time', async () => {
    let destroyed = false;
    let enqueueOption: ((resolve: () => unknown, payload: unknown) => void) | undefined;
    const context: ApiContext = {
      id: 'grid-option',
      getHandle: () => null,
      reveal: () => {},
      isDestroyed: () => destroyed,
      destroy: () => { destroyed = true; },
      registerOptionEmitter: (enqueue) => { enqueueOption = enqueue; },
    };
    const api = createGridApi(context);
    const optionListener = vi.fn();
    enqueueOption?.(() => optionListener, { type: 'rowEditingStopped' });
    api.destroy?.();
    await tick();
    expect(optionListener).not.toHaveBeenCalled();
    // A fresh option entry after destroy is refused at enqueue time.
    enqueueOption?.(() => optionListener, { type: 'rowEditingStopped' });
    await tick();
    expect(optionListener).not.toHaveBeenCalled();
  });

  it('delivers option callbacks on the same deferred turn while alive', async () => {
    let enqueueOption: ((resolve: () => unknown, payload: unknown) => void) | undefined;
    const context: ApiContext = {
      ...contextWith(null),
      registerOptionEmitter: (enqueue) => { enqueueOption = enqueue; },
    };
    createGridApi(context);
    const optionListener = vi.fn();
    const payload = { type: 'findChanged' };
    enqueueOption?.(() => optionListener, payload);
    expect(optionListener).not.toHaveBeenCalled();
    await tick();
    expect(optionListener).toHaveBeenCalledWith(payload);
  });

  it('resolves the option handler at flush time, so pre-flush replaces and clears win', async () => {
    let enqueueOption: ((resolve: () => unknown, payload: unknown) => void) | undefined;
    const context: ApiContext = {
      ...contextWith(null),
      registerOptionEmitter: (enqueue) => { enqueueOption = enqueue; },
    };
    createGridApi(context);
    const calls: string[] = [];
    let live: (() => void) | undefined = () => calls.push('v1');
    const payload = { type: 'rowEditingStarted' };
    enqueueOption?.(() => live, payload);
    live = () => calls.push('v2');
    await tick();
    expect(calls).toEqual(['v2']);
    // A resolver whose live value is no longer callable is simply skipped.
    enqueueOption?.(() => live, payload);
    live = undefined;
    await tick();
    expect(calls).toEqual(['v2']);
  });

  it('isolates a throwing listener so later entries still drain', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const api = createGridApi(contextWith(null));
    const failure = new Error('boom');
    const later = vi.fn();
    api.addEventListener?.('rowClicked', () => { throw failure; });
    api.addEventListener?.('rowClicked', later);
    api.dispatchEvent?.(new Event('rowClicked'));
    await tick();
    // The deliberate divergence from the reference's propagating throw: the
    // error is reported, never rethrown, and the second listener still runs.
    expect(later).toHaveBeenCalledOnce();
    expect(errorSpy).toHaveBeenCalledWith('[opengrid/compat] event listener failed', failure);
    errorSpy.mockRestore();
  });

  it('stays silent when the context is already destroyed at construction', () => {
    let destroyed = true;
    let emit: ((type: string, props: Record<string, unknown>) => boolean) | undefined;
    const context: ApiContext = {
      id: 'grid-late-teardown',
      getHandle: () => null,
      reveal: () => {},
      isDestroyed: () => destroyed,
      // Mirrors create-grid: a late registration on a dead grid runs at once.
      destroy: () => { destroyed = true; },
      registerEmitter: (registered) => { emit = registered; },
      registerTeardown: (fn) => { if (destroyed) fn(); },
    };
    const api = createGridApi(context);
    const listener = vi.fn();
    api.addEventListener?.('findChanged', listener);
    expect(api.dispatchEvent?.(new Event('findChanged'))).toBeUndefined();
    expect(emit?.('findChanged', { type: 'findChanged' })).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it('stamps plain-object and DOM carriers in place before queueing', async () => {
    const api = createGridApi(contextWith(null));
    const sent = { type: 'customPlain', foo: 42 };
    const seen = vi.fn();
    api.addEventListener?.('customPlain', seen);
    expect(api.dispatchEvent?.(sent)).toBeUndefined();
    // Stamping happens synchronously at dispatch, ahead of the deferred flush.
    expect((sent as Record<string, unknown>).api).toBe(api);
    expect(Object.prototype.hasOwnProperty.call(sent, 'context')).toBe(true);
    await tick();
    expect(seen).toHaveBeenCalledWith(sent);
    const dom = new Event('customDom');
    expect(() => api.dispatchEvent?.(dom)).not.toThrow();
    expect((dom as unknown as Record<string, unknown>).api).toBe(api);
    expect('context' in dom).toBe(true);
  });

  it('raises native assignment TypeErrors on bad receivers while alive', () => {
    const api = createGridApi(contextWith(null));
    expect(() => api.dispatchEvent?.(null)).toThrow(TypeError);
    expect(() => api.dispatchEvent?.(7)).toThrow(TypeError);
    expect(() => api.dispatchEvent?.('x')).toThrow(TypeError);
    expect(() => api.dispatchEvent?.(Object.freeze({ type: 'frozen' }))).toThrow(TypeError);
    // Blank or non-string tags match no listeners but never throw: the stamp
    // itself is the only validation on the carrier.
    expect(() => api.dispatchEvent?.({})).not.toThrow();
    expect(() => api.dispatchEvent?.({ type: '' })).not.toThrow();
  });

  it('becomes a fully inert no-op after destroy, even for bad receivers', () => {
    const api = createGridApi(contextWith(null));
    api.destroy?.();
    const lone = { type: 'afterDeath' };
    expect(() => api.dispatchEvent?.(null)).not.toThrow();
    expect(() => api.dispatchEvent?.(lone)).not.toThrow();
    expect('api' in lone).toBe(false);
  });
});
