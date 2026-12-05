import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { paste } from './clipboard';

async function openSheet(page: Page) {
  await page.goto('/react17-arco262-ts4/dist/?schema-sheet');
  const grid = page.getByRole('grid', { name: 'Schema editing' });
  const cell = (column: string) => grid.locator(`[data-og-row-index="0"] [data-og-col-id="${column}"]`);
  return { grid, cell, lastEdit: page.getByLabel('Last edit'), revision: page.getByLabel('Revision') };
}

test('@m3 ProGrid pastes numbers into blank money cells and rejects invalid values atomically', async ({ page }) => {
  const { grid, cell, lastEdit, revision } = await openSheet(page);
  const balance = cell('balance');
  await balance.click();
  await paste(grid, '7.50');
  await expect(lastEdit).toHaveText('[{"rowId":"1","columnId":"balance","value":7.5}]');
  await paste(grid, '');
  await expect(lastEdit).toHaveText('[{"rowId":"1","columnId":"balance","value":null}]');
  await paste(grid, 'seven');
  await expect(page.getByRole('alert')).toContainText('requires a number');
  await expect(revision).toHaveText('2');
  await expect(balance).toBeEmpty();

  await paste(grid, '3.25\r\ninvalid');
  const balances = grid.locator('[role=gridcell][data-og-col-id=balance]');
  await expect(balances).toHaveText(['', '$10.00']);
  await expect(revision).toHaveText('2');
  await paste(grid, '0');
  await expect(lastEdit).toHaveText('[{"rowId":"1","columnId":"balance","value":0}]');
  await grid.press('Control+z');
  await expect(balance).toBeEmpty();
});

test('@m3 ProGrid pastes option labels and ISO dates through its column schema', async ({ page }) => {
  const { grid, cell, lastEdit, revision } = await openSheet(page);
  await cell('status').click();
  await paste(grid, 'Paused');
  await expect(lastEdit).toHaveText('[{"rowId":"1","columnId":"status","value":false}]');
  await paste(grid, '3');
  await expect(lastEdit).toHaveText('[{"rowId":"1","columnId":"status","value":3}]');
  await paste(grid, 'Unknown');
  await expect(page.getByRole('alert')).toContainText('requires a valid option');
  await expect(revision).toHaveText('2');

  await cell('period').click();
  await paste(grid, '/2026-11-18\t2026-11-17\t2026-11-18 09:30');
  await expect(lastEdit).toHaveText(JSON.stringify([
    { rowId: '1', columnId: 'period', value: '/2026-11-18' },
    { rowId: '1', columnId: 'due', value: '2026-11-17' },
    { rowId: '1', columnId: 'updated', value: '2026-11-18T09:30Z' },
  ]));
  await cell('due').click();
  await paste(grid, '2026-02-30');
  await expect(page.getByRole('alert')).toContainText('requires a valid date');
  await expect(revision).toHaveText('3');
});

test('@m3 ProGrid uses the paste parser registered by a custom value type', async ({ page }) => {
  const { grid, cell, lastEdit } = await openSheet(page);
  await cell('units').click();
  await paste(grid, 'dozen');
  await expect(lastEdit).toHaveText('[{"rowId":"1","columnId":"units","value":12}]');
  await expect(cell('units')).toContainText('12 units');
});
