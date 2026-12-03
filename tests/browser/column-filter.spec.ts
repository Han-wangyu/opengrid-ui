import { expect, test } from '@playwright/test';

test('@m2 keeps an Arco column filter draft independent of the query form', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?crud=filters');
  const region = page.getByRole('region', { name: 'Arco migration' });
  const grid = region.getByRole('grid', { name: 'Invoices' });
  const form = region.getByRole('form', { name: 'Search' });
  const account = form.getByRole('textbox', { name: 'Account' });
  const trigger = grid.getByRole('button', { name: 'Filter Status' });
  const popup = region.getByRole('dialog', { name: 'Filter Status' });
  const status = popup.getByRole('combobox', { name: 'Status' });
  const requests = () => page.evaluate(() => window.__opengridCrud?.map(({ query }) =>
    [query.pagination.page, query.filters]));
  const latest = () => requests().then(calls => calls?.slice(-1));

  await region.getByRole('button', { name: 'Next page' }).click();
  await expect(grid.getByRole('gridcell', { name: 'Northwind' })).toBeVisible();
  await account.fill('Northwind');
  await trigger.press('Enter');
  await expect(status).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(trigger).toHaveAttribute('aria-controls', (await popup.getAttribute('id'))!);
  expect(await popup.evaluate(element => [element.parentElement?.getAttribute('data-og-theme'), element.getAttribute('lang')])).toEqual(['arco', 'en-US']);
  await status.selectOption({ label: 'Closed' });
  expect(await requests()).toEqual([[1, []], [2, []]]);
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.press('Enter');
  await expect(status.locator('option:checked')).toHaveText('—');
  await status.selectOption({ label: 'Closed' });
  await popup.getByRole('button', { name: 'Search' }).click();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('data-og-filtered', 'true');
  await expect(grid.getByRole('gridcell', { name: 'Morrow' })).toBeVisible();
  await expect.poll(latest).toEqual([[1, [{ id: 'status', values: ['Closed'] }]]]);
  await expect(account).toHaveValue('Northwind');

  await trigger.press('Enter');
  expect(await status.locator('option:checked').textContent()).toBe('Closed');
  await popup.getByRole('button', { name: 'Clear filter' }).click();
  await expect(popup).toHaveCount(0);
  await expect(trigger).not.toHaveAttribute('data-og-filtered');
  await expect.poll(latest).toEqual([[1, []]]);
  await expect(account).toHaveValue('Northwind');
  await form.getByRole('button', { name: 'Search' }).click();
  await expect.poll(latest).toEqual([[1, [{ id: 'account', values: ['Northwind'] }]]]);
  expect(await requests()).toHaveLength(5);
});

test('@m2 anchors the localized Ant filter in its dark scope and dismisses it without submitting', async ({ page }) => {
  await page.setViewportSize({ width: 540, height: 700 });
  await page.goto('/react19-arco266-antd529/dist/?crud=filters');
  const antd = page.getByRole('region', { name: 'Ant migration' });
  const arco = page.getByRole('region', { name: 'Arco migration' });
  const popup = antd.getByRole('dialog', { name: '筛选 Status' });
  const status = popup.getByRole('combobox', { name: 'Status' });
  const trigger = antd.getByRole('button', { name: '筛选 Status', exact: true });
  await antd.getByRole('button', { name: '全屏', exact: true }).click();
  await trigger.click();
  await expect(status).toBeFocused();
  expect(await popup.evaluate(element => ({
    scope: element.parentElement?.getAttribute('data-og-theme'),
    lang: element.getAttribute('lang'),
    background: getComputedStyle(element).backgroundColor,
  }))).toEqual({
    scope: 'antd', lang: 'zh-CN',
    background: await antd.locator('.og-pro').first().evaluate(element => getComputedStyle(element).backgroundColor),
  });
  await expect(arco.getByRole('dialog')).toHaveCount(0);
  const box = await popup.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(8);
  expect(box!.x + box!.width).toBeLessThanOrEqual(532);
  expect(box!.y).toBeGreaterThanOrEqual(8);
  expect(box!.y + box!.height).toBeLessThanOrEqual(692);
  await status.selectOption({ label: 'Closed' });
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(antd.getByRole('button', { name: '退出全屏' })).toBeVisible();
  await page.keyboard.press('Escape');

  await trigger.click();
  const account = antd.getByRole('textbox', { name: 'Account' });
  await account.click();
  await expect(popup).toHaveCount(0);
  await expect(account).toBeFocused();
  expect(await page.evaluate(() => window.categoryControl?.map(query => query.filters))).toEqual([[]]);
  await expect(antd.getByRole('gridcell', { name: 'Lumen' })).toBeVisible();
});
