export interface ExternalStore<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
  update(update: (current: T) => T): void;
}

export function createStore<T>(initial: T): ExternalStore<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    update(update) {
      const next = update(state);
      if (Object.is(next, state)) return;
      state = next;
      listeners.forEach(listener => listener());
    },
  };
}
