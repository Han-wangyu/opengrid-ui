import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const host = '/react19-arco266-antd529/dist/?crud';
const calls = (page: Page) => page.evaluate(() => window.__opengridCrud?.map(call => ({
  tab: call.query.activeTab, page: call.query.pagination.page, aborted: call.signal.aborted,
})));

test('@m2 migrates Arco and Ant columns, keeps selection across pages, and handles controlled rejection', async ({ page }) => {
  await page.goto(host);
  const arco = page.getByRole('region', { name: 'Arco migration' });
  const ant = page.getByRole('region', { name: 'Ant migration' });
  await expect(arco.getByRole('gridcell', { name: /Lumen/ })).toBeVisible();
  await expect(ant.getByRole('gridcell', { name: 'Lumen' })).toBeVisible();
  expect(await calls(page)).toEqual([{ tab: 'all', page: 1, aborted: false }]);
  await expect(arco.getByRole('columnheader', { name: 'Amount' })).toHaveCount(0);
  await arco.getByRole('row', { name: /Lumen/ }).getByRole('checkbox').check();
  await arco.getByRole('button', { name: 'Next page' }).click();
  await expect(arco.getByRole('gridcell', { name: /Northwind/ })).toBeVisible();
  await expect(arco.getByRole('status')).toHaveText(/1 selected/);
  await page.goBack();
  await expect(arco.getByRole('row', { name: /Lumen/ }).getByRole('checkbox')).toBeChecked();
  await ant.getByRole('tab', { name: 'Open records' }).click();
  await expect(ant.getByRole('tab', { name: 'All records' })).toHaveAttribute('aria-selected', 'true');
  await expect(ant.getByRole('gridcell', { name: 'Morrow' })).toBeVisible();
  expect(page.workers()).toHaveLength(0);
});

test('@m2 reads a deep link and suppresses stale A to B to A results', async ({ page }) => {
  const params = new URLSearchParams({ 'records.page': '{"page":2,"pageSize":2}', 'records.tab': '"all"' });
  await page.goto(host + '&race&' + params);
  const panel = page.getByRole('region', { name: 'Arco migration' });
  await expect.poll(async () => (await calls(page))?.length).toBe(1);
  await panel.getByRole('tab', { name: /Open records/ }).click();
  await expect.poll(async () => (await calls(page))?.length).toBe(2);
  await panel.getByRole('tab', { name: /All records/ }).click();
  await expect(panel.getByRole('gridcell', { name: /Lumen \/ request 3/ })).toBeVisible();
  await expect.poll(() => calls(page)).toEqual([
    { tab: 'all', page: 2, aborted: true }, { tab: 'open', page: 1, aborted: true }, { tab: 'all', page: 1, aborted: false },
  ]);
  await expect(panel.getByRole('tab', { name: 'Open records3' })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(panel.getByRole('gridcell', { name: /Lumen \/ request 3/ })).toBeVisible();
});
