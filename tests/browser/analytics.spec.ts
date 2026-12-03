import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

declare global {
  interface Window {
    analyticsWorkers: { name: string; worker: Worker }[];
    pivotColumns: { name: string; length: number }[][];
    holdPivot: boolean;
    holdFormula: boolean;
    formulaReplyHeld: boolean;
    releasePivot?: () => void;
  }
}

async function observeAnalytics(page: Page) {
  await page.addInitScript(() => {
    window.analyticsWorkers = [];
    window.pivotColumns = [];
    window.holdPivot = false;
    window.holdFormula = false;
    window.formulaReplyHeld = false;
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        const name = options?.name;
        if (name === 'opengrid-formulas' || name === 'opengrid-pivot') window.analyticsWorkers.push({ name, worker: this });
        if (name === 'opengrid-pivot') {
          super.addEventListener('message', event => {
            if (!window.holdPivot || !event.isTrusted) return;
            window.holdPivot = false;
            event.stopImmediatePropagation();
            window.releasePivot = () => this.dispatchEvent(new MessageEvent('message', { data: event.data }));
          });
        }
        if (name === 'opengrid-formulas') {
          super.addEventListener('message', event => {
            if (!window.holdFormula || !event.isTrusted) return;
            window.holdFormula = false;
            window.formulaReplyHeld = true;
            event.stopImmediatePropagation();
          });
        }
      }

      postMessage(data: { columns?: [string, ArrayLike<unknown>][] }, transfer?: Transferable[]) {
        if (data.columns) {
          window.pivotColumns.push(data.columns.map(([name, column]) => ({ name, length: column.length })));
        }
        super.postMessage(data, transfer ?? []);
      }
    };
  });
}

const startedWorkers = (page: Page) => page.evaluate(() => window.analyticsWorkers.map(({ name }) => name));

async function workerNamed(page: Page, name: string) {
  const workers = await Promise.all(page.workers().map(async worker => ({
    worker, name: await worker.evaluate(() => self.name).catch(() => undefined),
  })));
  return workers.find(candidate => candidate.name === name)?.worker;
}

test('@m4 starts analytics Workers on demand and keeps the most recent pivot layout', async ({ page }) => {
  await observeAnalytics(page);
  const wasmRequests: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.endsWith('.wasm')) wasmRequests.push(request.url()); });
  await page.goto('/docs/');
  await expect(page.getByRole('grid', { name: 'Invoices' })).toBeVisible();
  expect(await startedWorkers(page)).toEqual([]);

  await page.getByRole('tab', { name: 'Pivot' }).click();
  const report = page.getByRole('grid', { name: 'Pivot report' });
  await expect(report.getByRole('row', { name: /East.*680/ })).toBeVisible();
  await page.evaluate(() => { window.holdPivot = true; });
  await page.getByRole('combobox', { name: 'Add Columns' }).selectOption('status');
  await expect.poll(() => page.evaluate(() => typeof window.releasePivot)).toBe('function');
  await page.getByRole('combobox', { name: 'Add Rows' }).selectOption('status');
  await expect(report.getByRole('row', { name: /East \/ paid.*680/ })).toBeVisible();
  expect(wasmRequests).toEqual([]);
  await page.evaluate(() => {
    window.releasePivot!();
    return new Promise(resolve => requestAnimationFrame(resolve));
  });
  await expect(report.getByRole('row', { name: /East \/ paid.*680/ })).toBeVisible();
  expect(await page.evaluate(() => window.pivotColumns)).toEqual([
    [{ name: 'region', length: 5 }, { name: 'amount', length: 5 }],
    [{ name: 'status', length: 5 }],
    [],
  ]);
  const smallPivotClosed = (await workerNamed(page, 'opengrid-pivot'))!.waitForEvent('close');
  await page.getByRole('combobox', { name: 'Sample rows' }).selectOption('500000');
  await smallPivotClosed;
  await expect(page.getByLabel('Pivot engine')).toHaveText('WebAssembly');
  await expect(report.getByRole('row', { name: /East \/ paid.*68000000/ })).toBeVisible();
  expect(wasmRequests).toHaveLength(1);
  const pivotClosed = (await workerNamed(page, 'opengrid-pivot'))!.waitForEvent('close');
  await page.getByRole('tab', { name: 'Formulas' }).click();
  await pivotClosed;
  const result = page.getByLabel('Result');
  await expect(result).toHaveText('680');
  await page.getByRole('textbox', { name: 'Formula', exact: true }).fill('=B1');
  await expect(result).toHaveText('#CYCLE!');
  await page.getByRole('textbox', { name: 'Formula', exact: true }).fill('=SUM(A1:A2)');
  await expect(result).toHaveText('680');
  expect(await startedWorkers(page)).toEqual(['opengrid-pivot', 'opengrid-pivot', 'opengrid-formulas']);
  const formulaClosed = (await workerNamed(page, 'opengrid-formulas'))!.waitForEvent('close');
  await page.getByRole('tab', { name: 'CRUD' }).click();
  await formulaClosed;
});

test('@m4 pivots 500k packed React 17 rows and recovers an in-flight formula edit', async ({ page }) => {
  await observeAnalytics(page);
  await page.goto('/react17-arco262-ts4/dist/?enterprise&volume=500000');
  const report = page.getByRole('grid', { name: 'Pivot result' });
  await expect(report.getByRole('row', { name: /East.*250000.*verified 250000/ })).toBeVisible();
  await expect(report.getByRole('row', { name: /West.*500000.*verified 250000/ })).toBeVisible();
  await expect(page.getByLabel('Pivot engine')).toHaveText('WebAssembly');
  expect(await page.evaluate(() => window.pivotColumns)).toEqual([
    [{ name: 'region', length: 500_000 }, { name: 'amount', length: 500_000 }],
  ]);
  const formula = page.getByRole('region', { name: 'Formula' });
  await expect(formula.getByLabel('Formula result')).toHaveText('98');
  await formula.getByRole('spinbutton', { name: 'First region' }).fill('100');
  await expect(formula.getByLabel('Formula result')).toHaveText('146');
  await page.evaluate(() => { window.holdFormula = true; });
  await formula.getByRole('spinbutton', { name: 'Second region' }).fill('200');
  await expect.poll(() => page.evaluate(() => window.formulaReplyHeld)).toBe(true);
  await expect(formula.getByLabel('Formula result')).toHaveText('146');
  await page.evaluate(() => {
    const active = window.analyticsWorkers.find(({ name }) => name === 'opengrid-formulas')!.worker;
    active.terminate();
    active.dispatchEvent(new ErrorEvent('error', { message: 'Simulated worker exit' }));
  });
  await expect(formula.getByLabel('Formula result')).toHaveText('300');
  expect((await startedWorkers(page)).filter(name => name === 'opengrid-formulas')).toHaveLength(1);
});

test('@m4 keeps the 500k pivot report correct when its WASM asset is unavailable', async ({ page }) => {
  let blocked = 0;
  await page.route('**/*.wasm', route => { blocked++; return route.abort(); });
  await page.goto('/react17-arco262-ts4/dist/?enterprise&volume=500000');
  const report = page.getByRole('grid', { name: 'Pivot result' });
  await expect(report.getByRole('row', { name: /East.*250000.*verified 250000/ })).toBeVisible();
  await expect(report.getByRole('row', { name: /West.*500000.*verified 250000/ })).toBeVisible();
  await expect(page.getByLabel('Pivot engine')).toHaveText('JavaScript');
  expect(blocked).toBe(1);
});
