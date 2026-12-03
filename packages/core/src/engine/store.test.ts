import { expect, it, vi } from 'vitest';
import { createStore } from './store';

it('publishes changed snapshots and supports unsubscription', () => {
  const store = createStore(1);
  const listener = vi.fn();
  const unsubscribe = store.subscribe(listener);
  store.update(value => value);
  store.update(value => value + 2);
  expect(store.getSnapshot()).toBe(3);
  expect(listener).toHaveBeenCalledTimes(1);
  unsubscribe();
  store.update(() => 10);
  expect(listener).toHaveBeenCalledTimes(1);
});
