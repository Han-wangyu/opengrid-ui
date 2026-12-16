import { beforeEach, describe, expect, it, vi } from 'vitest';

const render = vi.fn();
const unmountComponentAtNode = vi.fn();

vi.mock('react-dom', () => ({
  default: { render, unmountComponentAtNode },
}));

import type { CompatGridBridge } from './compat-grid';
import type { MountGuard } from './mount-types';

const bridge: CompatGridBridge = { setHandle: vi.fn() };
const api = { getGridId: () => 'grid-test' } as never;

function guard(destroyed: boolean): MountGuard {
  return { isDestroyed: () => destroyed };
}

describe('mountLegacyGrid', () => {
  beforeEach(() => {
    render.mockClear();
    unmountComponentAtNode.mockClear();
  });

  it('refuses to render once the grid was destroyed', async () => {
    const { mountLegacyGrid } = await import('./mount-legacy');
    const mounted = await mountLegacyGrid({} as HTMLElement, {}, bridge, guard(true), api);
    expect(mounted).toBeNull();
    expect(render).not.toHaveBeenCalled();
  });

  it('renders through the CJS default export and unmounts the container', async () => {
    const { mountLegacyGrid } = await import('./mount-legacy');
    const element = { id: 'legacy-host' } as HTMLElement;
    const mounted = await mountLegacyGrid(element, {}, bridge, guard(false), api);
    expect(render).toHaveBeenCalledOnce();
    expect(render.mock.calls[0]?.[1]).toBe(element);
    mounted?.unmount();
    expect(unmountComponentAtNode).toHaveBeenCalledWith(element);
  });

  it('aborts when destroy() lands while the react-dom import is pending', async () => {
    const { mountLegacyGrid } = await import('./mount-legacy');
    let destroyed = false;
    const racingGuard: MountGuard = { isDestroyed: () => destroyed };
    const mountPromise = mountLegacyGrid({} as HTMLElement, {}, bridge, racingGuard, api);
    // The first guard check already passed; flip before the dynamic import
    // microtask resumes so the post-import guard must short-circuit.
    destroyed = true;
    const mounted = await mountPromise;
    expect(mounted).toBeNull();
    expect(render).not.toHaveBeenCalled();
  });

  it('falls back to the namespace itself when no default export exists', async () => {
    const namespaceRender = vi.fn();
    const namespaceUnmount = vi.fn();
    vi.resetModules();
    vi.doMock('react-dom', () => ({
      default: undefined,
      render: namespaceRender,
      unmountComponentAtNode: namespaceUnmount,
    }));
    const { mountLegacyGrid } = await import('./mount-legacy');
    const element = {} as HTMLElement;
    const mounted = await mountLegacyGrid(element, {}, bridge, guard(false), api);
    expect(namespaceRender).toHaveBeenCalledOnce();
    mounted?.unmount();
    expect(namespaceUnmount).toHaveBeenCalledWith(element);
    vi.doUnmock('react-dom');
    vi.resetModules();
  });

  it('releases the container when render throws synchronously', async () => {
    vi.resetModules();
    vi.doMock('react-dom', () => ({ default: { render, unmountComponentAtNode } }));
    const { mountLegacyGrid } = await import('./mount-legacy');
    const element = { id: 'legacy-boom-host' } as HTMLElement;
    render.mockImplementationOnce(() => {
      throw new Error('render boom');
    });
    await expect(mountLegacyGrid(element, {}, bridge, guard(false), api)).rejects.toThrow('render boom');
    expect(render).toHaveBeenCalledOnce();
    expect(unmountComponentAtNode).toHaveBeenCalledWith(element);
    vi.doUnmock('react-dom');
    vi.resetModules();
  });

  it('surfaces the render error even when cleanup unmount also throws', async () => {
    vi.resetModules();
    vi.doMock('react-dom', () => ({ default: { render, unmountComponentAtNode } }));
    const { mountLegacyGrid } = await import('./mount-legacy');
    const element = { id: 'legacy-double-boom-host' } as HTMLElement;
    render.mockImplementationOnce(() => {
      throw new Error('render boom');
    });
    unmountComponentAtNode.mockImplementationOnce(() => {
      throw new Error('unmount boom');
    });
    await expect(mountLegacyGrid(element, {}, bridge, guard(false), api)).rejects.toThrow('render boom');
    expect(unmountComponentAtNode).toHaveBeenCalledOnce();
    vi.doUnmock('react-dom');
    vi.resetModules();
  });
});
