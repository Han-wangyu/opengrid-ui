import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface GridEvent {
  type: string;
  source?: string;
}

interface ApplyParams {
  state?: Array<Record<string, unknown>>;
  defaultState?: Record<string, unknown>;
}

interface GridApi {
  setGridOption(key: string, value: unknown): void;
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  applyColumnState(params: ApplyParams): boolean;
  resetColumnState(): void;
}

interface ProbeWindow extends Window {
  __api: GridApi;
  __everythingSources: string[];
}

test('M7 round-49 array columnDefs emit one initial gridInitializing everything event', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const sources = await page.evaluate(() => (window as unknown as ProbeWindow).__everythingSources);
    expect(sources, side).toEqual(['gridInitializing']);
  }
});

test('M7 round-49 empty grids reject apply and stay silent on reset', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const win = window as unknown as ProbeWindow;
      const api = win.__api;
      api.setGridOption('columnDefs', []);
      await new Promise(resolve => setTimeout(resolve, 80));
      const events: string[] = [];
      api.addEventListener('columnEverythingChanged', event => {
        events.push(`${event.type}:${event.source}`);
      });
      api.addEventListener('columnsReset', event => {
        events.push(`${event.type}:${event.source}`);
      });

      api.resetColumnState();
      const returns = {
        empty: api.applyColumnState({ state: [] }),
        unknown: api.applyColumnState({ state: [{ colId: 'missing', hide: true }] }),
        defaultOnly: api.applyColumnState({ defaultState: { hide: true } }),
        emptyObject: api.applyColumnState({}),
      };
      await new Promise(resolve => setTimeout(resolve, 80));
      return { returns, events };
    });

    expect(result.returns, side).toEqual({
      empty: false, unknown: false, defaultOnly: false, emptyObject: false,
    });
    expect(result.events, side).toEqual([]);
  }
});
