import { describe, expect, it, vi } from 'vitest';
import type { OgColumnStateStore } from '@opengrid-ui/core/column-menu';
import { createColumnStateMethods, type ColumnMethodContext } from './column-state-api';

function setup(hidden: ReadonlySet<string> = new Set()) {
  const reveal = vi.fn();
  const showMenu = vi.fn();
  const store = {
    has: (id: string) => id === 'a' || id === 'hidden',
    getHidden: () => hidden,
    resolveField: vi.fn(() => undefined),
  } as unknown as OgColumnStateStore;
  const context: ColumnMethodContext = {
    state: { controller: () => store },
    menu: { showMenu, hideMenu: vi.fn(), showChooser: vi.fn(), hideChooser: vi.fn() },
    getDefs: () => [],
  };
  const methods = createColumnStateMethods(context, { add: vi.fn() }, { reveal });
  return { reveal, showMenu, methods };
}

describe('round162 showColumnMenu reveal', () => {
  it('reveals a visible known column before deferred menu opening', () => {
    const { reveal, showMenu, methods } = setup();
    methods.showColumnMenu?.('a');
    expect(reveal).toHaveBeenCalledWith(null, 'a');
    expect(showMenu).toHaveBeenCalledWith('a');
  });

  it('does not scroll for hidden or unknown columns', () => {
    const { reveal, showMenu, methods } = setup(new Set(['hidden']));
    methods.showColumnMenu?.('hidden');
    methods.showColumnMenu?.('missing');
    expect(reveal).not.toHaveBeenCalled();
    expect(showMenu).toHaveBeenNthCalledWith(1, 'hidden');
    expect(showMenu).toHaveBeenNthCalledWith(2, 'missing');
  });

  it('reveals the resolved id while forwarding a column object unchanged', () => {
    const { reveal, showMenu, methods } = setup();
    const column = { getColId: () => 'a' };
    methods.showColumnMenu?.(column);
    expect(reveal).toHaveBeenCalledWith(null, 'a');
    expect(showMenu).toHaveBeenCalledWith(column);
  });
});
