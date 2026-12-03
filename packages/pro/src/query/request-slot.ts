interface RequestSlot {
  run<T>(key: string, execute: (signal: AbortSignal) => Promise<T>, receive: (value: T) => void, reject: (error: unknown) => void): boolean;
  cancel(): void;
}

export function requestSlot(): RequestSlot {
  let active: { key: string; controller: AbortController } | undefined;
  let generation = 0;
  function cancel() {
    generation++;
    active?.controller.abort();
    active = undefined;
  }
  return {
    run(key, execute, receive, reject) {
      if (active?.key === key) return false;
      cancel();
      const id = generation;
      const controller = new AbortController();
      active = { key, controller };
      void Promise.resolve().then(async () => {
        if (generation !== id) return;
        try {
          const value = await execute(controller.signal);
          if (generation !== id) return;
          active = undefined;
          receive(value);
        } catch (error) {
          if (generation !== id) return;
          active = undefined;
          reject(error);
        }
      });
      return true;
    },
    cancel,
  };
}
