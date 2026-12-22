import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const host = '/react17-arco262-ts4/dist/?local-worker=';
type QueryProbe = { id: number; columns: { key: string; length: number; numeric: boolean }[] };
declare global {
  interface Window {
    localWorkerProbes: QueryProbe[];
    releaseDelayedLocalReply?: () => void;
  }
}

async function probeWorker(page: Page, delayFirst = false) {
  await page.addInitScript(delay => {
    window.localWorkerProbes = [];
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (delay && options?.name === 'opengrid-local-query') {
          super.addEventListener('message', event => {
            if (!event.isTrusted || event.data.id !== 1) return;
            event.stopImmediatePropagation();
            window.releaseDelayedLocalReply = () => {
              this.dispatchEvent(new MessageEvent('message', { data: event.data }));
            };
          });
        }
      }
      postMessage(data: { id?: number; columns?: [string, ArrayLike<unknown>][] }, transfer?: Transferable[]) {
        if (data.id !== undefined && data.columns) {
          window.localWorkerProbes.push({
            id: data.id, columns: data.columns.map(([key, value]) => ({
              key, length: value.length, numeric: value instanceof Float64Array,
            })),
          });
        }
        super.postMessage(data, transfer ?? []);
      }
    };
  }, delayFirst);
}

function grid(page: Page) {
  return page.getByRole('grid', { name: 'Local records' });
}

function firstAmount(page: Page) {
  return grid(page).locator('[data-og-row-index="0"] [data-og-col-id="amount"]');
}

test('@m2 moves 500k local queries to a Worker and reuses columns for pagination', async ({ page }) => {
  await probeWorker(page);
  await page.goto(host + '500000');
  await expect(firstAmount(page)).toHaveText('0');
  expect(page.workers()).toHaveLength(0);

  await grid(page).locator('[role="columnheader"][data-og-col-id="amount"] .og-sort').click();
  await expect.poll(() => page.evaluate(() => window.localWorkerProbes)).toEqual([
    { id: 1, columns: [{ key: 'order:amount', length: 500_000, numeric: true }] },
  ]);
  await expect(firstAmount(page)).toHaveText('0');
  await expect(grid(page).locator('[data-og-row-index="1"] [data-og-col-id="amount"]')).toHaveText('1');
  expect(page.workers()).toHaveLength(1);

  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(firstAmount(page)).toHaveText('20');
  await page.getByRole('textbox', { name: 'Name' }).fill('REPEATED');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Page' })).toContainText('250000 rows');
  await expect(firstAmount(page)).toHaveText('1');
  expect(await page.evaluate(() => window.localWorkerProbes)).toEqual([
    { id: 1, columns: [{ key: 'order:amount', length: 500_000, numeric: true }] },
    { id: 2, columns: [] },
    { id: 3, columns: [{ key: 'contains:name', length: 500_000, numeric: false }] },
  ]);
  const closed = page.workers()[0]!.waitForEvent('close');
  await page.getByRole('button', { name: 'Use remote records' }).click();
  await closed;
  await expect(grid(page).getByRole('gridcell', { name: 'Remote record' })).toBeVisible();
  expect(page.workers()).toHaveLength(0);
});

test('@m2 ignores delayed Worker results and refreshes the local projection', async ({ page }) => {
  await probeWorker(page, true);
  await page.goto(host + '6000');
  const amount = grid(page).locator('[role="columnheader"][data-og-col-id="amount"] .og-sort');
  await amount.click();
  await expect.poll(() => page.evaluate(() => window.localWorkerProbes.length)).toBe(1);
  await amount.click();
  await expect(firstAmount(page)).toHaveText('5,999');
  await expect.poll(() => page.evaluate(() => typeof window.releaseDelayedLocalReply)).toBe('function');
  await page.evaluate(() => {
    window.releaseDelayedLocalReply!();
    return new Promise(resolve => requestAnimationFrame(resolve));
  });
  await expect(firstAmount(page)).toHaveText('5,999');
  await amount.click();
  await expect(firstAmount(page)).toHaveText('0');
  await amount.click();
  await expect(grid(page).locator('[data-og-row-index="1"] [data-og-col-id="amount"]')).toHaveText('1');

  await page.getByRole('button', { name: 'Change first amount' }).click();
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(firstAmount(page)).toHaveText('-7');
  await page.getByRole('button', { name: 'Replace first record' }).click();
  await expect(firstAmount(page)).toHaveText('-42');
  const closed = page.workers()[0]!.waitForEvent('close');
  await page.getByRole('button', { name: 'Unmount local grid' }).click();
  await closed;
});

test('@m2 keeps the 5,000-row boundary on the local query path', async ({ page }) => {
  await probeWorker(page);
  await page.goto(host + '5000');
  await grid(page).locator('[role="columnheader"][data-og-col-id="amount"] .og-sort').click();
  await expect(grid(page).locator('[data-og-row-index="1"] [data-og-col-id="amount"]')).toHaveText('1');
  expect(page.workers()).toHaveLength(0);
  expect(await page.evaluate(() => window.localWorkerProbes)).toEqual([]);
});

test('@m2 preserves local query results when the Worker script is unavailable', async ({ page }) => {
  let failed = 0;
  await page.route('**/assets/worker-*.js', route => {
    failed++;
    return route.abort();
  });
  await page.goto(host + '6000');
  await grid(page).locator('[role="columnheader"][data-og-col-id="amount"] .og-sort').click();
  await expect(grid(page).locator('[data-og-row-index="1"] [data-og-col-id="amount"]')).toHaveText('1');
  expect(failed).toBe(1);
});
