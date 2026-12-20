import { beforeEach, describe, expect, it, vi } from 'vitest';

const createRoot = vi.fn();
const render = vi.fn();
const unmount = vi.fn();

vi.mock('react-dom/client', () => ({
  createRoot: (element: HTMLElement) => {
    createRoot(element);
    return { render, unmount };
  },
}));

import { mountClientGrid } from './mount-client';
import type { CompatGridBridge } from './compat-grid';
import type { MountGuard } from './mount-types';

const bridge: CompatGridBridge = { setHandle: vi.fn() };
const api = { getGridId: () => 'grid-test' } as never;

function guard(destroyed: boolean): MountGuard {
  return { isDestroyed: () => destroyed };
}

describe('mountClientGrid', () => {
  beforeEach(() => {
    createRoot.mockClear();
    render.mockClear();
    unmount.mockClear();
  });

  it('refuses to create a root once the grid was destroyed', async () => {
    const mounted = await mountClientGrid({} as HTMLElement, {}, bridge, guard(true), api);
    expect(mounted).toBeNull();
    expect(createRoot).not.toHaveBeenCalled();
  });

  it('unmounts immediately when destroy lands between createRoot and render', async () => {
    let firstCheck = true;
    const racingGuard: MountGuard = {
      isDestroyed: () => {
        if (firstCheck) {
          firstCheck = false;
          return false;
        }
        return true;
      },
    };
    const mounted = await mountClientGrid({} as HTMLElement, {}, bridge, racingGuard, api);
    expect(mounted).toBeNull();
    expect(createRoot).toHaveBeenCalledOnce();
    expect(unmount).toHaveBeenCalledOnce();
    expect(render).not.toHaveBeenCalled();
  });

  it('renders the compat grid and unmounts through the returned handle', () => {
    const element = { id: 'host' } as HTMLElement;
    const mounted = mountClientGrid(element, {}, bridge, guard(false), api);
    expect(mounted).not.toBeInstanceOf(Promise);
    expect(createRoot).toHaveBeenCalledWith(element);
    expect(render).toHaveBeenCalledOnce();
    mounted?.unmount();
    expect(unmount).toHaveBeenCalledOnce();
  });

  it('unmounts the created root when render throws synchronously', () => {
    render.mockImplementationOnce(() => {
      throw new Error('render boom');
    });
    const element = { id: 'boom-host' } as HTMLElement;
    expect(() => mountClientGrid(element, {}, bridge, guard(false), api)).toThrow('render boom');
    expect(createRoot).toHaveBeenCalledOnce();
    expect(render).toHaveBeenCalledOnce();
    expect(unmount).toHaveBeenCalledOnce();
  });

  it('surfaces the render error even when cleanup unmount also throws', () => {
    render.mockImplementationOnce(() => {
      throw new Error('render boom');
    });
    unmount.mockImplementationOnce(() => {
      throw new Error('unmount boom');
    });
    const element = { id: 'double-boom-host' } as HTMLElement;
    expect(() => mountClientGrid(element, {}, bridge, guard(false), api)).toThrow('render boom');
    expect(unmount).toHaveBeenCalledOnce();
  });
});
