import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';

const before = ['owner', 'name', 'amount', 'currency', 'status', 'region', 'note'];
const moved = ['owner', 'name', 'status', 'region', 'amount', 'currency', 'note'];
const withFee = ['owner', 'name', 'status', 'region', 'amount', 'fee', 'currency', 'note'];
const afterPin = ['owner', 'name', 'status', 'amount', 'currency', 'fee', 'region', 'note'];
const cells = (grid: Locator) => grid.locator('[data-og-row-index="0"] [role="gridcell"]:not([data-og-col-id="__og_selection"])');
const ids = (grid: Locator) => cells(grid).evaluateAll(items => items.map(item => item.getAttribute('data-og-col-id')));
const header = (grid: Locator, id: string) => grid.locator(`[role=columnheader][data-og-col-id="${id}"]`);

test('@m2 shares Pro header, settings, exports and persisted column order', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?pro-column-order');
  const grid = page.getByRole('grid', { name: 'Column preferences' });
  await expect.poll(() => ids(grid)).toEqual(before);
  await expect(header(grid, '__og_selection').getByRole('button')).toHaveCount(0);
  await expect(header(grid, 'owner')).toHaveAttribute('data-og-pinned', 'left');
  const grip = header(grid, 'finance').getByRole('button', { name: 'Move Finance' });
  const origin = (await grip.boundingBox())!;
  const target = (await header(grid, 'operations').boundingBox())!;
  await page.mouse.move(origin.x + origin.width / 2, origin.y + origin.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width * 0.85, target.y + target.height / 2, { steps: 10 });
  await expect(header(grid, 'operations')).toHaveAttribute('data-og-col-drop', 'after');
  await page.mouse.up();
  await expect.poll(() => ids(grid)).toEqual(moved);

  await page.getByText('Columns', { exact: true }).click();
  const settings = page.locator('.og-pro-column-list');
  await expect(settings.locator('li > label')).toHaveText(['Owner', 'Asset', 'Status', 'Region', 'Amount', 'Fee', 'Currency', 'Note']);
  await settings.getByRole('checkbox', { name: 'Fee', exact: true }).check();
  await expect.poll(() => ids(grid)).toEqual(withFee);
  await settings.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: 'Currency', exact: true }) })
    .getByRole('button', { name: 'Move up' }).click();
  await settings.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: 'Region', exact: true }) })
    .getByRole('combobox', { name: 'Pin column' }).selectOption('right');
  await expect.poll(() => ids(grid)).toEqual(afterPin);
  await expect(header(grid, 'region')).toHaveAttribute('data-og-pinned', 'right');

  await page.getByRole('button', { name: 'Export Excel' }).click();
  await expect(page.getByLabel('Exported columns')).toHaveText(afterPin.join(','));
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const downloaded = await downloading;
  expect((await readFile((await downloaded.path())!, 'utf8')).trim().split('\r\n')).toEqual([
    'Owner,Asset,Status,Amount,Currency,Fee,Region,Note', 'Team A,Atlas,Open,20,USD,2,East,Review',
  ]);
  await expect.poll(() => page.evaluate(() => {
    const value = localStorage.getItem('pro-column-order');
    if (!value) return null;
    const saved = JSON.parse(value);
    return { order: saved.columnOrder, fee: saved.columnVisibility.fee, right: saved.columnPinning.right };
  })).toEqual({
    order: ['owner', 'name', 'status', 'region', 'amount', 'currency', 'fee', 'note'],
    fee: true, right: ['note', 'region'],
  });
  expect(await page.evaluate(() => window.columnPreferenceRequests)).toBe(1);
  await page.reload();
  await expect.poll(() => ids(grid)).toEqual(afterPin);
});

test('@m2 waits for a Pro controlled header order and keeps keyboard focus after acceptance', async ({ page }) => {
  await page.goto('/react19-arco266-antd529/dist/?pro-column-order=controlled');
  const grid = page.getByRole('grid', { name: 'Column preferences' });
  await expect.poll(() => ids(grid)).toEqual(before);
  const grip = header(grid, 'finance').getByRole('button', { name: '移动Finance' });
  await grip.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByLabel('Proposed columns')).toHaveText(withFee.join(','));
  await expect.poll(() => ids(grid)).toEqual(before);
  await expect(grip).toBeFocused();

  await page.getByLabel('Apply order').check();
  await grip.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => ids(grid)).toEqual(moved);
  await expect(grip).toBeFocused();
  await expect(grid.getByRole('status')).toHaveText('已将Finance移到Operations之后。');
  expect(await page.evaluate(() => window.columnPreferenceRequests)).toBe(1);
});
