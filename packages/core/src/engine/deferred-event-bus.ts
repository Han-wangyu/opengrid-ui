// Generic per-turn macrotask event queue, split out of any grid dialect:
// callers decide which event types bypass the queue and how a failing
// listener is reported. A dispatch snapshots every current listener into one
// batch and a single timer flushes it, so listeners never run on the
// dispatching stack, removeEventListener after dispatch cannot unqueue a
// snapshot, and entries queued before destroy still drain afterwards.
export interface DeferredQueuedCall {
  payload: unknown;
  // Direct entries snapshot the listener; option entries resolve a live
  // handler at flush time and re-check liveness, so a queued pre-destroy
  // event still reaches direct listeners while the option channel goes silent.
  listener?: (payload: unknown) => void;
  resolve?: () => unknown;
  option: boolean;
}

export class DeferredEventBus {
  private readonly registry = new Map<string, Set<(payload: unknown) => void>>();

  private queue: DeferredQueuedCall[] = [];

  private scheduled = false;

  constructor(
    private readonly isDestroyed: () => boolean,
    private readonly syncEventTypes: ReadonlySet<string>,
    private readonly onError: (error: unknown) => void,
  ) {}

  add(type: string, listener: (payload: unknown) => void): void {
    if (this.isDestroyed()) return;
    let listeners = this.registry.get(type);
    if (!listeners) { listeners = new Set(); this.registry.set(type, listeners); }
    listeners.add(listener);
  }

  // Only affects later dispatches: entries already snapshotted into the queue
  // keep their direct listener reference and cannot be unqueued.
  remove(type: string, listener: (payload: unknown) => void): void {
    this.registry.get(type)?.delete(listener);
  }

  dispatch(type: string, payload: unknown): boolean {
    if (this.isDestroyed()) return false;
    const listeners = this.registry.get(type);
    if (this.syncEventTypes.has(type)) {
      if (listeners) {
        for (const listener of listeners) this.invoke(listener, payload);
      }
      return true;
    }
    if (listeners) {
      for (const listener of listeners) this.queue.push({ payload, listener, option: false });
    }
    this.schedule();
    return true;
  }

  enqueueOption(resolve: () => unknown, payload: unknown): void {
    if (this.isDestroyed()) return;
    this.queue.push({ payload, resolve, option: true });
    this.schedule();
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true; setTimeout(() => this.flush(), 0);
  }

  private flush(): void {
    // Release the schedule flag and swap the queue before invoking anything:
    // a reentrant dispatch from inside a listener queues a fresh batch with
    // its own timer instead of being walked on the current stack.
    const batch = this.queue; this.queue = []; this.scheduled = false;
    for (const entry of batch) {
      if (entry.option) {
        if (this.isDestroyed()) continue;
        const handler = entry.resolve?.();
        if (typeof handler !== 'function') continue;
        this.invoke(handler as (payload: unknown) => void, entry.payload);
        continue;
      }
      if (entry.listener) this.invoke(entry.listener, entry.payload);
    }
  }

  // One throwing listener must not strand the entries queued behind it.
  private invoke(listener: (payload: unknown) => void, payload: unknown): void {
    try { listener(payload); }
    catch (error) { this.onError(error); }
  }
}
