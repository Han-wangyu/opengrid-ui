import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { RangeStats, SelectionSummaryQuery } from '../../packages/core/src/engine/protocol';

declare global {
  interface Window {
    selectionQueries: SelectionSummaryQuery[];
    selectionReplies: RangeStats[];
    selectionWindows: number[];
    holdSelectionSummary: boolean;
    releaseSelectionSummary?: () => void;
  }
}

async function observeSelection(page: Page) {
  await page.addInitScript(() => {
    window.selectionQueries = [];
    window.selectionReplies = [];
    window.selectionWindows = [];
    window.holdSelectionSummary = false;
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', event => {
          if (!event.isTrusted) return;
          const result = event.data.payload;
          if (result?.kind === 'window') window.selectionWindows.push(result.value.rowIds.length);
          if (result?.kind !== 'summarize') return;
          window.selectionReplies.push(result.value);
          if (!window.holdSelectionSummary) return;
          window.holdSelectionSummary = false;
          event.stopImmediatePropagation();
          window.releaseSelectionSummary = () => this.dispatchEvent(new MessageEvent('message', { data: event.data }));
        });
      }
      postMessage(message: { payload: { kind: string; query?: SelectionSummaryQuery } }, transfer?: Transferable[]) {
        if (message.payload.kind === 'summarize' && message.payload.query) window.selectionQueries.push(message.payload.query);
        super.postMessage(message, transfer ?? []);
      }
    };
  });
}

for (const engine of ['js', 'wasm']) {
  test(`@m3 summarizes 14 million selected cells in the ${engine} worker`, async ({ page }) => {
    await observeSelection(page);
    await page.goto(`/benchmark/?sheet&engine=${engine}`);
    const grid = page.getByRole('grid', { name: 'Benchmark grid' });
    const row0 = grid.locator('[data-og-row-index="0"]');
    await expect(row0).toBeVisible();
    if (engine === 'wasm') {
      await grid.locator('[role="columnheader"][data-og-col-id="revenue"] .og-sort').click();
      await expect(row0.locator('[data-og-col-id="revenue"]')).toHaveText('2');
    }

    await grid.focus();
    const activeId = await grid.getAttribute('aria-activedescendant');
    expect(activeId).toBeTruthy();
    const scroll = grid.locator('[data-og-scroll]');
    const offset = await scroll.evaluate(element => [element.scrollTop, element.scrollLeft]);
    await page.keyboard.press('Control+a');
    await expect(grid).toHaveAttribute('aria-activedescendant', activeId!);
    await expect(grid).toBeFocused();
    const status = page.locator('.og-sheet-status');
    await expect(status.getByText('Count 14000000', { exact: true })).toBeVisible();
    await expect(status.getByText('Sum 379409275662', { exact: true })).toBeVisible();
    await expect(status.getByText('Average 27100.663', { exact: true })).toBeVisible();
    await expect(status.getByText('Min 0', { exact: true })).toBeVisible();
    await expect(status.getByText('Max 999998', { exact: true })).toBeVisible();
    const traffic = await page.evaluate(() => ({
      queries: window.selectionQueries, replies: window.selectionReplies, windows: window.selectionWindows,
    }));
    expect(traffic.queries).toHaveLength(1);
    expect(traffic.queries[0]?.ranges).toHaveLength(1);
    expect(traffic.queries[0]?.ranges[0]?.rowRange).toEqual([0, 500_000]);
    expect(traffic.queries[0]?.ranges[0]?.columnIds).toHaveLength(28);
    expect(traffic.replies).toEqual([{ count: 14_000_000, sum: 379_409_275_662,
      average: 379_409_275_662 / 14_000_000, min: 0, max: 999_998 }]);
    expect(Math.max(...traffic.windows)).toBeLessThanOrEqual(384);
    expect(await scroll.evaluate(element => [element.scrollTop, element.scrollLeft])).toEqual(offset);

    if (engine === 'js') {
      await page.evaluate(() => { window.holdSelectionSummary = true; });
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+a');
      await expect.poll(() => page.evaluate(() => typeof window.releaseSelectionSummary)).toBe('function');
      await page.keyboard.press('Escape');
      await page.evaluate(() => {
        window.releaseSelectionSummary!();
        return new Promise(resolve => requestAnimationFrame(resolve));
      });
      await expect(status).toHaveCount(0);
      await row0.locator('[data-og-col-id="revenue"]').click();
      await expect(status.getByText('Count 1', { exact: true })).toBeVisible();
    }
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

async function openSourceSummary(page: Page, mode: string) {
  await page.goto(`/react17-arco262-ts4/dist/?selection-source=${mode}`);
  const grid = page.getByRole('grid', { name: 'Source selection' });
  await expect(grid.getByRole('gridcell', { name: '1', exact: true })).toBeVisible();
  await grid.focus();
  return { grid, status: page.locator('.og-sheet-status') };
}

test('@m3 rejects an incomplete status-bar window and summarizes the next selection', async ({ page }) => {
  const { grid, status } = await openSourceSummary(page, 'short');
  await page.keyboard.press('Control+a');
  await expect(page.getByRole('alert')).toContainText('Summary source returned 4095 rows for [4096, 8192)');
  await expect(status).toHaveCount(0);
  await grid.getByRole('gridcell', { name: '2', exact: true }).click();
  await expect(status.getByText('Count 1', { exact: true })).toBeVisible();
  await expect(status.getByText('Sum 2', { exact: true })).toBeVisible();
});

for (const mode of ['held', 'delegated']) {
  test(`@m3 cancels a superseded ${mode} source summary`, async ({ page }) => {
    const { grid, status } = await openSourceSummary(page, mode);
    await page.keyboard.press('Control+a');
    await expect.poll(() => page.evaluate(() => typeof window.selectionSourceTrace.release)).toBe('function');
    await grid.getByRole('gridcell', { name: '2', exact: true }).click();
    await expect(status.getByText('Sum 2', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.selectionSourceTrace.aborts)).toBe(1);
    if (mode === 'delegated') {
      expect(await page.evaluate(() => window.selectionSourceTrace.summaries)).toEqual([
        [{ rowRange: [0, 12_000], columnIds: ['value'] }], [{ rowRange: [1, 2], columnIds: ['value'] }],
      ]);
    }
    await page.evaluate(async () => {
      window.selectionSourceTrace.release!();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    expect(await page.evaluate(() => window.selectionSourceTrace.released)).toBe(true);
    await expect(status.getByText('Count 1', { exact: true })).toBeVisible();
    await expect(status.getByText('Sum 2', { exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
