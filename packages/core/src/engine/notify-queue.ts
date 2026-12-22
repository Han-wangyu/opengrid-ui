// Versioned notification queue with two-phase commit parking, split out of
// any specific engine so the commit boundary lives in one place. Outside a
// hold, bump/dispatch fire synchronously; while a run() frame or the flush()
// replay itself is active (hold > 0), they park in pending (1 = bump,
// 2 = bump plus dispatch). Nested run() frames share the outermost hold, so
// a reentrant commit cannot disarm it; the flush loop drains work parked by
// subscriber reentry before a single emit that reads the final host state.
// Notifications therefore replay only after the caller's rollback catch has
// exited, so a throwing user callback can never rewind a commit that has
// already landed.
export interface NotifyHost {
  readonly destroyed: boolean;
  emitEvent(): void;
}

export class NotifyQueue {
  private version = 0;

  private readonly listeners = new Set<() => void>();

  private pending = 0;

  private hold = 0;

  constructor(private readonly host: NotifyHost) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  get isOutermost(): boolean {
    return this.hold === 1;
  }

  clear(): void {
    this.listeners.clear();
  }

  bump(): void {
    // Parked levels only ever climb 0 -> 1 -> 2, so a bump promotes idle to 1
    // and leaves an already-parked level (including a pending dispatch) intact.
    if (this.hold) this.pending ||= 1;
    else this.tick();
  }

  dispatch(): void {
    if (this.hold) this.pending = 2;
    else if (!this.host.destroyed) this.host.emitEvent();
  }

  // Runs fn with notifications parked. Nested frames share the outermost hold.
  // An outermost throw clears parked work by default; keep flushes committed
  // work instead while preserving the original exception.
  run<T>(fn: () => T, keep = false): T {
    this.hold += 1;
    let flushAfterThrow = false;
    try {
      return fn();
    } catch (error) {
      if (this.hold === 1) {
        flushAfterThrow = keep;
        if (!keep) this.pending = 0;
      }
      throw error;
    } finally {
      this.hold -= 1;
      if (flushAfterThrow) {
        try { this.flush(); } catch { /* preserve the commit's original error */ }
      }
    }
  }

  // Returns the notifications still parked afterwards: zero means the flush
  // drained everything (or there was nothing), a positive value means a
  // reentrant hold blocked replay and the work is waiting on an outer frame.
  flush(): number {
    if (this.hold || !this.pending) return this.pending;
    this.hold = 1;
    let shouldDispatch = false;
    try {
      // Reentrant commits from inside tick() park fresh work; drain every
      // layer before the single emit, which reads the final host state.
      while (this.pending) {
        if (this.pending === 2) shouldDispatch = true;
        this.pending = 0;
        if (this.host.destroyed) break;
        this.tick();
      }
    } catch (error) {
      // A subscriber aborted the flush: drop the stranded park so a later
      // unrelated flush can never ghost-emit work from the failed cycle.
      this.pending = 0;
      throw error;
    } finally {
      // Release before emitting: a listener that reenters with a full commit
      // gets its own run()/flush() cycle instead of parking behind a drain
      // loop that has already finished.
      this.hold = 0;
    }
    if (shouldDispatch && !this.host.destroyed) this.host.emitEvent();
    return this.pending;
  }

  private tick(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}
