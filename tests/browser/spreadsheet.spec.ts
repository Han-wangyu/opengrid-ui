import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { EditBatch } from '../../packages/core/src/engine/protocol';
import { paste } from './clipboard';

for (const engine of ['js', 'wasm']) {
  test(`@m3 pastes across 180 rows, refreshes sorted windows, and undoes after ${engine} worker replay`, async ({ page }) => {
    await sortedPaste(page, engine);
  });
}

test('@m3 restores the submitted dataset, sort and edit when a packed host reuses their inputs', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?worker-checkpoint');
  await page.getByRole('button', { name: 'Reuse host inputs and restart Worker' }).click();
  await expect(page.getByLabel('Recovery result')).toHaveText('[[5,10,20],[5,10,20]]');
});

async function sortedPaste(page: Page, engine: string) {
  await page.goto(`/benchmark/?sheet&engine=${engine}`);
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  const revenue = (row: number) => grid.locator(`[data-og-row-index="${row}"] [data-og-col-id="revenue"]`);
  await expect(revenue(0)).toBeVisible();
  await grid.locator('[role="columnheader"][data-og-col-id="revenue"] .og-sort').click();
  await expect(revenue(0)).toHaveText('2');
  await revenue(0).click();
  await expect(revenue(0)).toHaveAttribute('data-og-selected', 'true');
  await paste(grid, Array.from({ length: 180 }, (_, index) => String(-90000 + index)).join('\r\n'));
  await expect(revenue(0)).toHaveText('-90000');
  await grid.locator('[data-og-scroll]').evaluate(element => { element.scrollTop = 2845; });
  await expect(revenue(179)).toHaveText('-89821');
  await page.getByRole('button', { name: 'Restart worker' }).click();
  await expect(revenue(179)).toHaveText('-89821');
  await grid.focus();
  await page.keyboard.press('Control+z');
  await page.getByRole('button', { name: 'First row' }).click();
  await expect(revenue(0)).toHaveText('2');
  await grid.focus();
  await page.keyboard.press('Control+Shift+z');
  await expect(revenue(0)).toHaveText('-90000');
  await expect(page.getByRole('alert')).toHaveCount(0);
}

interface ObservedEdit {
  epoch: number;
  txId: string;
  revision: number;
  mode: EditBatch['mode'];
  columns: [string, number][];
}

declare global {
  interface Window {
    editBatches: ObservedEdit[];
    loseEditAck: boolean;
    resumeInitialReset?: () => void;
  }
}

test('@m3 retries a columnar paste whose acknowledgement was lost and preserves undo on WASM', async ({ page }) => {
  await page.addInitScript(() => {
    window.editBatches = [];
    window.loseEditAck = false;
    let delayReset = true;
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', event => {
          const kind = event.data.payload?.kind;
          if (delayReset && kind === 'reset') {
            delayReset = false;
            event.stopImmediatePropagation();
            window.resumeInitialReset = () => this.dispatchEvent(new MessageEvent('message', { data: event.data }));
            return;
          }
          if (!window.loseEditAck || kind !== 'edit') return;
          window.loseEditAck = false;
          event.stopImmediatePropagation();
          this.dispatchEvent(new ErrorEvent('error', { message: 'Lost the edit acknowledgement' }));
        });
      }

      postMessage(message: { datasetEpoch: number; payload: { kind: string; batch?: EditBatch } }, transfer?: Transferable[]) {
        const { batch } = message.payload;
        if (message.payload.kind === 'edit' && batch) {
          window.editBatches.push({
            epoch: message.datasetEpoch, txId: batch.txId, revision: batch.baseRevision, mode: batch.mode,
            columns: batch.mode === 'cells' ? batch.changes.map(patch => [patch.columnId, 1])
              : batch.changes.map(patch => [patch.columnId, patch.rowIds.length]),
          });
        }
        super.postMessage(message, transfer ?? []);
      }
    };
  });
  await page.goto('/benchmark/?sheet&engine=wasm');
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  const firstRow = grid.locator('[data-og-row-index="0"]');
  const metric = (column: number) => firstRow.locator(`[data-og-col-id="metric-${column}"]`);
  const revenue = firstRow.locator('[data-og-col-id="revenue"]');
  const sort = grid.locator('[role="columnheader"][data-og-col-id="revenue"] .og-sort');
  await expect.poll(() => page.evaluate(() => typeof window.resumeInitialReset)).toBe('function');
  await expect(grid.locator('[role=columnheader][data-og-col-id=revenue]')).toHaveText('Revenue');
  await expect(sort).toHaveCount(0);
  await page.evaluate(() => window.resumeInitialReset!());
  await sort.click();
  await expect(revenue).toHaveText('2');
  const priorMetric = await metric(1).textContent();

  await metric(0).click();
  await paste(grid, '-100');
  await expect(metric(0)).toHaveText('-100');
  await page.evaluate(() => { window.loseEditAck = true; });
  const tsv = Array.from({ length: 180 }, (_, index) => `${-1000 - index}\t${-2000 - index}`).join('\r\n');
  await paste(grid, tsv);
  await expect(metric(0)).toHaveText('-1000');
  await expect(metric(1)).toHaveText('-2000');
  await expect(revenue).toHaveText('2');

  const attempts = await page.evaluate(() => window.editBatches);
  expect(attempts).toHaveLength(4);
  const [initial, interrupted, replay, retry] = attempts as [ObservedEdit, ObservedEdit, ObservedEdit, ObservedEdit];
  expect(initial).toMatchObject({ mode: 'cells', revision: 0, columns: [['metric-0', 1]] });
  expect(interrupted).toMatchObject({
    mode: 'columnar-patch', revision: 1, columns: [['metric-0', 180], ['metric-1', 180]],
  });
  expect(replay.epoch).toBeGreaterThan(initial.epoch);
  expect(replay).toEqual({ ...initial, epoch: replay.epoch });
  expect(retry).toEqual({ ...interrupted, epoch: replay.epoch });

  await grid.focus();
  await page.keyboard.press('Control+z');
  await expect(metric(0)).toHaveText('-100');
  await expect(metric(1)).toHaveText(priorMetric!);
  await page.keyboard.press('Control+Shift+z');
  await expect(metric(0)).toHaveText('-1000');
  await expect(metric(1)).toHaveText('-2000');
  expect(await page.evaluate(() => window.editBatches.slice(-2).map(({ revision, mode }) => [revision, mode])))
    .toEqual([[2, 'columnar-patch'], [3, 'columnar-patch']]);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('@m3 keeps an IME editor open and validates a whole paste before writing', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?sheet');
  const grid = page.getByRole('grid', { name: 'Editing fixture' });
  const first = grid.getByRole('gridcell', { name: 'Ada' });
  await first.dblclick();
  const editor = grid.getByRole('textbox', { name: 'Edit cell' });
  await expect(editor).toBeVisible();
  await editor.dispatchEvent('compositionstart');
  await editor.fill('中文输入');
  await editor.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229 });
  await expect(editor).toBeVisible();
  await editor.dispatchEvent('compositionend', { data: '中文输入' });
  await editor.press('Enter');
  await expect(grid.getByRole('gridcell', { name: '中文输入' })).toBeVisible();

  await grid.getByRole('gridcell', { name: '14' }).click();
  await paste(grid, '99\r\n-3');
  await expect(page.getByRole('alert')).toHaveText(/cannot be negative/);
  await expect(grid.getByRole('gridcell', { name: '14' })).toBeVisible();
  await expect(grid.getByRole('gridcell', { name: '28' })).toBeVisible();

  await paste(grid, '99\r\n'.repeat(150_000));
  await expect(grid.locator('[role=gridcell][data-og-col-id=score]')).toHaveText(['99', '99', '99', '99']);
});

test('@m3 direct keyboard typing keeps the opening character instead of overwriting it', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?sheet');
  const grid = page.getByRole('grid', { name: 'Editing fixture' });
  const name = grid.getByRole('gridcell', { name: 'Ada' });
  await name.click();
  await grid.focus();
  await page.keyboard.type('h');
  const editor = grid.getByRole('textbox', { name: 'Edit cell' });
  await expect(editor).toBeVisible();
  await expect(editor).toHaveValue('h');
  await page.keyboard.type('ello');
  await expect(editor).toHaveValue('hello');
  await editor.press('Enter');
  await expect(grid.getByRole('gridcell', { name: 'hello' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('@m3 applies pending edits, pastes and undo in input order', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?sheet=ordered');
  const grid = page.getByRole('grid', { name: 'Editing fixture' });
  const score = grid.locator('[role=gridcell][data-og-col-id=score]').first();
  const revision = page.getByLabel('Edit revision');
  await score.dblclick();
  const editor = grid.getByRole('textbox', { name: 'Edit cell' });
  await editor.fill('21');
  await editor.press('Enter');
  const finish = page.getByRole('button', { name: 'Finish validation' });
  await expect(finish).toBeVisible();

  await paste(grid, '22');
  await paste(grid, '14');
  await grid.press('Control+z');
  await finish.click();

  await expect(revision).toHaveText('4');
  await expect(score).toHaveText('22');
  await grid.press('Control+Shift+z');
  await expect(revision).toHaveText('5');
  await expect(score).toHaveText('14');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('@m3 fills drag selections, reports aggregates, and copies TSV', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/react17-arco262-ts4/dist/?sheet');
  const grid = page.getByRole('grid', { name: 'Editing fixture' });
  const scores = grid.locator('[role=gridcell][data-og-col-id=score]');
  await scores.nth(0).click();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.getByRole('status').filter({ hasText: /Sum 42/ })).toHaveText(/Sum 42/);
  const fill = await grid.getByRole('button', { name: 'Fill selection' }).boundingBox();
  const fourth = await scores.nth(3).boundingBox();
  if (!fill || !fourth) throw new Error('Could not find spreadsheet drag targets');
  await page.mouse.move(fill.x + fill.width / 2, fill.y + fill.height / 2);
  await page.mouse.down();
  await page.mouse.move(fourth.x + fourth.width / 2, fourth.y + fourth.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(scores).toHaveText(['14', '28', '14', '28']);
  await expect(page.getByRole('status').filter({ hasText: /Sum 84/ })).toHaveText(/Sum 84/);
  await scores.nth(0).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('14\r\n28\r\n14\r\n28');
});

test('@m3 ProGrid edits schema values through the same validation and history', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?schema-sheet');
  const grid = page.getByRole('grid', { name: 'Schema editing' });
  const ada = grid.getByRole('row', { name: /^Ada/ });
  const cell = (id: string) => ada.locator(`[data-og-col-id="${id}"]`);
  const revision = page.getByLabel('Revision');

  await cell('status').dblclick();
  const option = grid.getByRole('combobox', { name: 'Edit cell: Status' });
  await expect(option).toBeFocused();
  await option.selectOption({ label: 'Closed' });
  await option.press('Enter');
  await expect(cell('status')).toContainText('Closed');
  await expect(page.getByLabel('Last edit')).toHaveText('[{"rowId":"1","columnId":"status","value":"closed"}]');

  await cell('balance').dblclick();
  const balance = grid.getByRole('spinbutton', { name: 'Edit cell: Balance' });
  await balance.fill('-7.50');
  await balance.press('Enter');
  await expect(page.getByRole('alert')).toHaveText(/Balance must be nonnegative/);
  await expect(revision).toHaveText('1');
  await cell('balance').dblclick();
  await balance.fill('7.50');
  await balance.press('Enter');
  await expect(cell('balance')).toContainText('$7.50');
  await expect(page.getByLabel('Last edit')).toHaveText('[{"rowId":"1","columnId":"balance","value":7.5}]');

  await cell('units').dblclick();
  const units = grid.getByRole('spinbutton', { name: 'Edit cell: Units' });
  await units.fill('9');
  await units.press('Escape');
  await expect(cell('units')).toContainText('2 units');
  await expect(revision).toHaveText('2');
  await cell('units').dblclick();
  await units.fill('9');
  await units.press('Enter');
  await expect(cell('units')).toContainText('9 units');
  await expect(revision).toHaveText('3');

  await cell('period').dblclick();
  const start = grid.getByLabel('Edit cell: Period Start date');
  const end = grid.getByLabel('Edit cell: Period End date');
  await expect(start).toHaveValue('2026-11-10');
  await end.focus();
  await expect(revision).toHaveText('3');
  await end.fill('2026-11-18');
  await end.press('Enter');
  await expect(cell('period')).toContainText('Nov 18, 2026');
  await expect(page.getByLabel('Last edit')).toHaveText('[{"rowId":"1","columnId":"period","value":"2026-11-10/2026-11-18"}]');
  await page.keyboard.press('Control+z');
  await expect(cell('period')).toContainText('Nov 12, 2026');
  await page.keyboard.press('Control+Shift+z');
  await expect(cell('period')).toContainText('Nov 18, 2026');

  await cell('name').dblclick();
  await expect(grid.locator('[data-og-editing]')).toHaveCount(0);
  await expect(revision).toHaveText('6');
  await paste(grid, 'Blocked\topen');
  await expect(page.getByRole('alert')).toHaveText(/read-only/);
  await expect(cell('name')).toHaveText('Ada');
  await expect(revision).toHaveText('6');
});

test('@m3 a scoped AntD editor inherits the Chinese spreadsheet locale', async ({ page }) => {
  await page.goto('/react19-arco266-antd529/dist/?schema-sheet=ant');
  const grid = page.getByRole('grid', { name: 'Schema editing' });
  await grid.getByRole('gridcell', { name: 'Open' }).dblclick();
  const option = grid.getByRole('combobox', { name: '编辑单元格: Status' });
  await expect(option).toBeFocused();
  await option.selectOption({ label: 'Closed' });
  await option.press('Enter');
  await expect(page.getByLabel('Revision')).toHaveText('1');
  await expect(grid.getByRole('gridcell', { name: 'Closed' })).toHaveCount(2);
});
