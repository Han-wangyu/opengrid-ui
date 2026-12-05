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

test('@m4 evaluates a 20,000-cell chain in a packed React 17 formula Worker', async ({ page }) => {
  const worker = page.waitForEvent('worker');
  await page.goto('/react17-arco262-ts4/dist/?formula-chain');
  const result = page.getByLabel('Last formula');
  await expect(result).toHaveText('20000');
  expect((await worker).url()).toMatch(/worker-.*\.js$/);
  await page.getByRole('spinbutton', { name: 'Chain start' }).fill('5');
  await expect(result).toHaveText('20004');
  await expect(page.getByLabel('Recalculated cells')).toHaveText('20000');
  const branch = page.getByRole('checkbox', { name: 'Enable circular branch' });
  await branch.check();
  await expect(result).toHaveText('#CYCLE!');
  await branch.uncheck();
  await expect(result).toHaveText('20004');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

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
  const formulaClosed = (await workerNamed(page, 'opengrid-formulas'))!.waitForEvent('close');
  await page.evaluate(() => {
    const active = window.analyticsWorkers.find(({ name }) => name === 'opengrid-formulas')!.worker;
    active.dispatchEvent(new ErrorEvent('error', { message: 'Simulated worker exit' }));
  });
  await formulaClosed;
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

test('@m4 manages pivot report columns and moves grouping fields by drag and keyboard', async ({ page }) => {
  await observeAnalytics(page);
  await page.goto('/docs/');
  await page.getByRole('tab', { name: 'Pivot', exact: true }).click();
  const grid = page.getByRole('grid', { name: 'Pivot report' });
  const sidebar = page.getByRole('complementary', { name: 'Pivot and grouping' });
  const headings = grid.getByRole('columnheader');
  await expect(grid.getByRole('row', { name: /East.*680/ })).toBeVisible();
  await sidebar.getByRole('combobox', { name: 'Add Columns' }).selectOption('status');
  await expect(headings).toHaveText(['Group', 'paid', 'draft']);
  const tab = sidebar.getByRole('tab', { name: 'Pivot layout' });
  await tab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(sidebar.getByRole('tab', { name: 'Columns', exact: true })).toBeFocused();

  const columnsPanel = sidebar.getByRole('tabpanel', { name: 'Columns' });
  await columnsPanel.getByRole('checkbox', { name: 'paid', exact: true }).uncheck();
  await expect(headings).toHaveText(['Group', 'draft']);
  await columnsPanel.getByRole('checkbox', { name: 'paid', exact: true }).check();
  const moveDraft = columnsPanel.getByRole('button', { name: 'Move up draft' });
  await moveDraft.press('Enter');
  await expect(headings).toHaveText(['Group', 'draft', 'paid']);
  await expect(moveDraft).toBeFocused();
  await columnsPanel.getByText('draft', { exact: true }).dragTo(
    columnsPanel.getByRole('listitem').filter({ hasText: 'paid' }), { targetPosition: { x: 40, y: 31 } },
  );
  await expect(headings).toHaveText(['Group', 'paid', 'draft']);
  expect(await page.evaluate(() => window.pivotColumns)).toHaveLength(2);

  await tab.click();
  const groups = sidebar.getByRole('group', { name: 'Rows', exact: true });
  await sidebar.getByRole('list', { name: 'Fields' }).getByText('Status', { exact: true })
    .dragTo(groups.getByRole('listitem').filter({ hasText: 'Region' }), { targetPosition: { x: 40, y: 31 } });
  await expect(grid.getByRole('row', { name: /East \/ paid.*680/ })).toBeVisible();
  await groups.getByRole('button', { name: 'Move up Status' }).press('Enter');
  await expect(grid.getByRole('row', { name: /paid \/ East.*680/ })).toBeVisible();

  const toggle = sidebar.getByRole('button', { name: 'Pivot and grouping', exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(tab).toBeHidden();
  await toggle.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
});

test('@m4 applies typed nested filters to a 500k pivot without retransferring projected columns', async ({ page }) => {
  await observeAnalytics(page);
  await page.goto('/docs/');
  await page.getByRole('tab', { name: 'Pivot', exact: true }).click();
  await page.getByRole('combobox', { name: 'Sample rows' }).selectOption('500000');
  await expect(page.getByLabel('Pivot engine')).toHaveText('WebAssembly');
  const grid = page.getByRole('grid', { name: 'Pivot report' });
  await expect(grid.getByRole('row', { name: /East.*68000000/ })).toBeVisible();
  const before = await page.evaluate(() => window.pivotColumns.length);

  const sidebar = page.getByRole('complementary', { name: 'Pivot and grouping' });
  await sidebar.getByRole('tab', { name: 'Filters', exact: true }).click();
  const panel = sidebar.getByRole('tabpanel', { name: 'Filters' });
  await panel.getByRole('button', { name: 'Add rule', exact: true }).click();
  const conditions = panel.locator('.og-pivot-condition');
  await conditions.nth(0).getByRole('combobox', { name: 'Field' }).selectOption('status');
  await conditions.nth(0).getByRole('combobox', { name: 'Operator' }).selectOption('in');
  await conditions.nth(0).getByRole('checkbox', { name: 'paid (300000)' }).check();
  await panel.getByRole('button', { name: 'Add group', exact: true }).click();
  await conditions.nth(1).getByRole('combobox', { name: 'Operator' }).selectOption('in');
  await conditions.nth(1).getByRole('checkbox', { name: 'South (200000)' }).check();
  const nested = panel.locator('.og-pivot-filter-group').nth(1);
  await nested.getByRole('button', { name: 'Add rule', exact: true }).click();
  await conditions.nth(2).getByRole('combobox', { name: 'Field' }).selectOption('amount');
  await conditions.nth(2).getByRole('combobox', { name: 'Operator' }).selectOption('greater');
  await conditions.nth(2).getByRole('spinbutton', { name: 'Value', exact: true }).fill('300');

  expect(await page.evaluate(() => window.pivotColumns.length)).toBe(before);
  await panel.getByRole('button', { name: 'Apply filters' }).click();
  await expect(grid.getByRole('row', { name: /East.*45000000/ })).toBeVisible();
  await expect(grid.getByRole('row', { name: /South.*21200000/ })).toBeVisible();
  await expect(grid.getByRole('row', { name: /West/ })).toHaveCount(0);
  await expect(page.getByLabel('Pivot engine')).toHaveText('WebAssembly');
  expect(await page.evaluate(() => window.pivotColumns.at(-1))).toEqual([{ name: 'status', length: 500_000 }]);

  await panel.getByRole('button', { name: 'Clear filters' }).click();
  await expect(grid.getByRole('row', { name: /East.*68000000/ })).toBeVisible();
  await expect(grid.getByRole('row', { name: /West.*18000000/ })).toBeVisible();
  expect(await page.evaluate(() => window.pivotColumns.at(-1))).toEqual([]);
});
