import { expect, test } from '@playwright/test';
import { paste } from './clipboard';

declare global {
  interface Window {
    heldViewRead?: () => void;
    retainedUndo?: () => void;
    staleViewportReads: number;
    viewEdits: number;
  }
}

for (const engine of ['js', 'wasm']) {
  test(`@m3 rejects a bulk paste when the ${engine} view is sorted between reads`, async ({ page }) => {
    await page.addInitScript(() => {
      window.viewEdits = 0;
      window.Worker = class extends Worker {
        postMessage(message: { payload: { kind: string; query?: { rowRange: [number, number]; columnIds: string[] } } }, transfer?: Transferable[]) {
          const { kind, query } = message.payload;
          if (kind === 'edit') window.viewEdits++;
          if (kind === 'window' && query?.rowRange[0] === 4096 && query.rowRange[1] === 8192
            && query.columnIds.length === 1 && query.columnIds[0] === 'revenue') {
            window.heldViewRead = () => super.postMessage(message, transfer ?? []);
            return;
          }
          super.postMessage(message, transfer ?? []);
        }
      };
    });
    await page.goto(`/benchmark/?sheet&engine=${engine}&rows=50000`);
    const grid = page.getByRole('grid', { name: 'Benchmark grid' });
    const first = grid.locator('[data-og-row-index="0"] [data-og-col-id="revenue"]');
    await first.click();
    await paste(grid, Array.from({ length: 8200 }, (_, index) => String(-90_000 - index)).join('\r\n'));
    await expect.poll(() => page.evaluate(() => typeof window.heldViewRead)).toBe('function');
    await grid.locator('[role="columnheader"][data-og-col-id="revenue"] .og-sort').click();
    await page.evaluate(() => window.heldViewRead!());
    await expect(page.getByRole('alert')).toHaveText('Error: The source view was replaced');
    await expect(first).toHaveText('2');
    expect(await page.evaluate(() => window.viewEdits)).toBe(0);

    await first.click();
    await paste(grid, '-875');
    await expect(first).toHaveText('-875');
    expect(await page.evaluate(() => window.viewEdits)).toBe(1);
  });
}

test('@m3 drops an obsolete viewport read when focus returns during undo', async ({ page }) => {
  await page.addInitScript(() => {
    window.staleViewportReads = 0;
    window.Worker = class extends Worker {
      postMessage(message: { payload: { kind: string; query?: { revision: number; columnIds: string[] }; batch?: { baseRevision: number } } },
        transfer?: Transferable[]) {
        const { kind, query, batch } = message.payload;
        if (kind === 'edit' && batch?.baseRevision === 1) {
          window.retainedUndo = () => super.postMessage(message, transfer ?? []);
          return;
        }
        if (kind === 'window' && query?.revision === 1 && query.columnIds.length > 1 && window.retainedUndo) {
          window.staleViewportReads++;
        }
        super.postMessage(message, transfer ?? []);
      }
    };
  });
  await page.goto('/benchmark/?sheet&engine=js&rows=50000');
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  const first = grid.locator('[data-og-row-index="0"] [data-og-col-id="revenue"]');
  await first.click();
  const previous = await first.textContent();
  await paste(grid, '-875');
  await expect(first).toHaveText('-875');
  await page.getByRole('button', { name: 'Last row', exact: true }).click();
  await expect(grid.locator('[data-og-row-index="49999"] [data-og-col-id="revenue"]')).toBeVisible();
  await grid.evaluate(element => {
    (element as HTMLElement).focus();
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(() => typeof window.retainedUndo)).toBe('function');
  await grid.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await page.evaluate(() => window.retainedUndo!());
  await expect(first).toHaveText(previous!);
  expect(await page.evaluate(() => window.staleViewportReads)).toBeGreaterThan(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
