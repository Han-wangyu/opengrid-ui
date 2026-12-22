import { describe, expect, it, vi } from 'vitest';
import { NotifyQueue } from './notify-queue';

function harness() {
  const host = {
    destroyed: false,
    emitEvent: vi.fn(),
  };
  const notifier = new NotifyQueue(host);
  return { host, notifier };
}

describe('NotifyQueue synchronous mode', () => {
  it('fires bump and dispatch immediately outside a run() block', () => {
    const { notifier, host } = harness();
    const listener = vi.fn();
    notifier.subscribe(listener);
    notifier.bump();
    expect(notifier.getVersion()).toBe(1);
    expect(listener).toHaveBeenCalledOnce();
    notifier.dispatch();
    expect(host.emitEvent).toHaveBeenCalledOnce();
  });

  it('unsubscribes only its own listener registration', () => {
    const { notifier } = harness();
    const first = vi.fn();
    const second = vi.fn();
    const unsubscribeFirst = notifier.subscribe(first);
    notifier.subscribe(second);
    unsubscribeFirst();
    notifier.bump();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });
});

describe('NotifyQueue parked mode', () => {
  it('replays one bump and one dispatch on the outermost flush()', () => {
    const { notifier, host } = harness();
    const listener = vi.fn();
    notifier.subscribe(listener);
    notifier.run(() => {
      notifier.bump();
      notifier.dispatch();
      expect(listener).not.toHaveBeenCalled();
    });
    expect(notifier.getVersion()).toBe(0);
    notifier.flush();
    expect(notifier.getVersion()).toBe(1);
    expect(listener).toHaveBeenCalledOnce();
    expect(host.emitEvent).toHaveBeenCalledOnce();
    // Flush is one-shot: consumed notifications are not replayed.
    notifier.flush();
    expect(host.emitEvent).toHaveBeenCalledOnce();
  });

  it('treats a nested flush() inside run() as a no-op so the outer hold survives', () => {
    const { notifier, host } = harness();
    const listener = vi.fn();
    notifier.subscribe(listener);
    notifier.run(() => {
      notifier.bump();
      // Reentrant commit from a user callback: its own run/flush must not
      // disarm the outer commit's parked state.
      notifier.run(() => undefined);
      notifier.flush();
      expect(listener).not.toHaveBeenCalled();
      expect(host.emitEvent).not.toHaveBeenCalled();
    });
    notifier.flush();
    expect(listener).toHaveBeenCalledOnce();
    expect(host.emitEvent).not.toHaveBeenCalled();
  });

  it('drains commits parked by a subscriber reentering during tick() and emits once', () => {
    const { notifier, host } = harness();
    let reentered = false;
    const order: number[] = [];
    notifier.subscribe(() => {
      order.push(notifier.getVersion());
      if (reentered) return;
      reentered = true;
      // Reentrant commit from inside a subscriber: the inner flush must no-op
      // and the outer flush drains the parked work instead of double-emitting.
      notifier.run(() => {
        notifier.bump();
        notifier.dispatch();
      });
      notifier.flush();
    });
    notifier.run(() => {
      notifier.bump();
      notifier.dispatch();
    });
    notifier.flush();
    // Two settled commits, two version increments, a single host emit: the
    // outer event must not be duplicated on the inner commit's state.
    expect(notifier.getVersion()).toBe(2);
    expect(order).toEqual([1, 2]);
    expect(host.emitEvent).toHaveBeenCalledOnce();
  });

  it('leaves no phantom hold after a no-op run() reenters during tick()', () => {
    const { notifier } = harness();
    let reentered = false;
    notifier.subscribe(() => {
      if (reentered) return;
      reentered = true;
      // An option write that produces no engine reaction still opens a run
      // frame; it must not park a hold that outlives the outer flush.
      notifier.run(() => undefined);
      notifier.flush();
    });
    notifier.run(() => notifier.bump());
    notifier.flush();
    expect(notifier.getVersion()).toBe(1);
    notifier.bump();
    expect(notifier.getVersion()).toBe(2);
  });

  it('propagates a throwing emit forward after the bump has landed', () => {
    const { notifier, host } = harness();
    host.emitEvent.mockImplementation(() => {
      throw new Error('emit boom');
    });
    notifier.run(() => {
      notifier.bump();
      notifier.dispatch();
    });
    expect(() => notifier.flush()).toThrow('emit boom');
    expect(notifier.getVersion()).toBe(1);
    expect(() => notifier.flush()).not.toThrow();
    expect(host.emitEvent).toHaveBeenCalledTimes(1);
  });

  it('stays silent when the host is destroyed after run() but before flush()', () => {
    const { notifier, host } = harness();
    const listener = vi.fn();
    notifier.subscribe(listener);
    notifier.run(() => {
      notifier.bump();
      notifier.dispatch();
    });
    host.destroyed = true;
    notifier.flush();
    expect(listener).not.toHaveBeenCalled();
    expect(host.emitEvent).not.toHaveBeenCalled();
    expect(notifier.getVersion()).toBe(0);
  });

  it('skips the emit when a subscriber destroys the host during a flush tick', () => {
    const { notifier, host } = harness();
    notifier.subscribe(() => {
      host.destroyed = true;
    });
    notifier.run(() => {
      notifier.bump();
      notifier.dispatch();
    });
    notifier.flush();
    expect(notifier.getVersion()).toBe(1);
    expect(host.emitEvent).not.toHaveBeenCalled();
  });

  it('clears parked notifications when run() throws and stays usable afterwards', () => {
    const { notifier, host } = harness();
    const listener = vi.fn();
    notifier.subscribe(listener);
    expect(() => notifier.run(() => {
      notifier.bump();
      throw new Error('compute boom');
    })).toThrow('compute boom');
    notifier.flush();
    expect(listener).not.toHaveBeenCalled();
    expect(host.emitEvent).not.toHaveBeenCalled();
    notifier.run(() => notifier.bump());
    notifier.flush();
    expect(notifier.getVersion()).toBe(1);
    expect(listener).toHaveBeenCalledOnce();
  });

  it('flushes parked work when the throw keeps committed notifications', () => {
    const { notifier, host } = harness();
    const listener = vi.fn();
    notifier.subscribe(listener);
    expect(() => notifier.run(() => {
      notifier.bump();
      notifier.dispatch();
      throw new Error('outer boom');
    }, true)).toThrow('outer boom');
    expect(listener).toHaveBeenCalledOnce();
    expect(host.emitEvent).toHaveBeenCalledOnce();
    expect(notifier.getVersion()).toBe(1);
    notifier.flush();
    expect(host.emitEvent).toHaveBeenCalledOnce();
  });

  it('preserves the original error when the kept flush throws', () => {
    const { notifier, host } = harness();
    host.emitEvent.mockImplementation(() => {
      throw new Error('flush boom');
    });
    expect(() => notifier.run(() => {
      notifier.bump();
      notifier.dispatch();
      throw new Error('outer boom');
    }, true)).toThrow('outer boom');
    expect(notifier.getVersion()).toBe(1);
    expect(() => notifier.bump()).not.toThrow();
  });

  it('discards the whole parked stack when a nested run() throws', () => {
    const { notifier } = harness();
    const listener = vi.fn();
    notifier.subscribe(listener);
    expect(() => notifier.run(() => {
      notifier.bump();
      notifier.run(() => {
        notifier.bump();
        throw new Error('nested boom');
      });
    })).toThrow('nested boom');
    notifier.flush();
    expect(listener).not.toHaveBeenCalled();
    expect(notifier.getVersion()).toBe(0);
  });

  it('drains a full reentrant commit made from inside emitEvent without stranding pending', () => {
    const { notifier, host } = harness();
    // A change listener performs another write while the outer flush is
    // emitting. The reentrant run/flush pair must complete normally (hold
    // already released) instead of parking behind a flush that has already
    // left its drain loop.
    let emitDepth = 0;
    host.emitEvent.mockImplementation(() => {
      emitDepth += 1;
      if (emitDepth !== 1) return;
      notifier.run(() => {
        notifier.bump();
        notifier.dispatch();
      });
      expect(notifier.flush()).toBe(0);
    });
    notifier.run(() => {
      notifier.bump();
      notifier.dispatch();
    });
    expect(notifier.flush()).toBe(0);
    expect(notifier.getVersion()).toBe(2);
    expect(host.emitEvent).toHaveBeenCalledTimes(2);
    // A later unrelated flush has nothing ghost-queued to emit.
    notifier.flush();
    expect(host.emitEvent).toHaveBeenCalledTimes(2);
  });

  it('drops parked work when a subscriber throws during the flush tick so no ghost event survives', () => {
    const { notifier, host } = harness();
    let reentered = false;
    notifier.subscribe(() => {
      if (reentered) return;
      reentered = true;
      // L1 parks a fresh reentrant commit, then L2's throw aborts the flush.
      notifier.run(() => {
        notifier.bump();
        notifier.dispatch();
      });
      notifier.flush();
      throw new Error('subscriber boom');
    });
    notifier.run(() => {
      notifier.bump();
      notifier.dispatch();
    });
    expect(() => notifier.flush()).toThrow('subscriber boom');
    // The stranded park must be discarded rather than ghost-emitted later.
    notifier.flush();
    expect(host.emitEvent).not.toHaveBeenCalled();
  });

  it('keeps the outer frame parked work when an inner run() throw is swallowed', () => {
    const { notifier } = harness();
    notifier.run(() => {
      notifier.bump();
      // Only the outermost frame's catch resets parked work: an inner failure
      // caught above the primitive must not erase the outer commit's bump.
      expect(() => notifier.run(() => {
        throw new Error('inner boom');
      })).toThrow('inner boom');
    });
    expect(notifier.getVersion()).toBe(0);
    notifier.flush();
    expect(notifier.getVersion()).toBe(1);
  });

  it('clear() drops every listener without touching the version', () => {
    const { notifier } = harness();
    const listener = vi.fn();
    notifier.subscribe(listener);
    notifier.bump();
    notifier.clear();
    notifier.bump();
    expect(listener).toHaveBeenCalledOnce();
    expect(notifier.getVersion()).toBe(2);
  });

  it('never emits to a host already destroyed when dispatch() runs outside a hold', () => {
    const { notifier, host } = harness();
    host.destroyed = true;
    notifier.dispatch();
    expect(host.emitEvent).not.toHaveBeenCalled();
  });
});
