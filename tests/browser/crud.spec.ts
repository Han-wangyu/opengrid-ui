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
  for (const sequence of [2, 1]) {
    await page.evaluate(async value => {
      window.__releaseCrudReply!(value);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, sequence);
    await expect(panel.getByRole('gridcell', { name: /Lumen \/ request 3/ })).toBeVisible();
  }
});

test('@m2 keeps auto-search when browser history changes the second grid', async ({ page }) => {
  await page.clock.install();
  await page.goto('/react17-arco262-ts4/dist/?crud=history');
  const invoices = page.getByRole('region', { name: 'Arco migration' });
  const related = page.getByRole('region', { name: 'Ant migration' });
  const requestFilters = () => page.evaluate(() => window.__opengridCrud?.map(({ query }) => query.filters));
  await expect(invoices.getByRole('gridcell', { name: 'Lumen' })).toBeVisible();
  await expect(related.getByRole('gridcell', { name: 'Lumen' })).toBeVisible();
  await related.getByRole('button', { name: 'Next page' }).click();
  await expect(related.getByRole('gridcell', { name: 'Northwind' })).toBeVisible();
  const account = invoices.getByRole('textbox', { name: 'Account' });
  await account.fill('Pillar');

  await page.goBack();
  await expect(related.getByRole('gridcell', { name: 'Lumen' })).toBeVisible();
  await page.goForward();
  await expect(related.getByRole('gridcell', { name: 'Northwind' })).toBeVisible();
  expect(await requestFilters()).toEqual([[]]);
  await page.clock.fastForward(30_000);
  await expect(invoices.getByRole('gridcell', { name: 'Pillar' })).toBeVisible();
  expect(await requestFilters()).toEqual([[], [{ id: 'account', values: ['Pillar'] }]]);
  expect(JSON.parse(new URL(page.url()).searchParams.get('related.page')!)).toEqual({ page: 2, pageSize: 2 });
  const entries = await page.evaluate(() => history.length);
  await page.goBack();
  await expect(invoices.getByRole('gridcell', { name: 'Lumen' })).toBeVisible();
  await expect(account).toHaveValue('');
  await expect(related.getByRole('gridcell', { name: 'Northwind' })).toBeVisible();
  expect(await requestFilters()).toEqual([[], [{ id: 'account', values: ['Pillar'] }], []]);
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test('@m2 restores a deep link on Back and Forward while stale requests are pending', async ({ page }) => {
  const params = new URLSearchParams({ 'records.page': '{"page":2,"pageSize":2}', 'records.tab': '"all"' });
  await page.goto(host + '&race&' + params);
  const panel = page.getByRole('region', { name: 'Arco migration' });
  await expect.poll(async () => (await calls(page))?.length).toBe(1);
  await panel.getByRole('tab', { name: /Open records/ }).click();
  await expect.poll(async () => (await calls(page))?.length).toBe(2);
  const entries = await page.evaluate(() => history.length);
  await page.goBack();
  await expect(panel.getByRole('gridcell', { name: /Northwind \/ request 3/ })).toBeVisible();
  await page.goForward();
  await expect(panel.getByRole('gridcell', { name: /Lumen \/ request 4/ })).toBeVisible();
  expect(await calls(page)).toEqual([
    { tab: 'all', page: 2, aborted: true }, { tab: 'open', page: 1, aborted: true },
    { tab: 'all', page: 2, aborted: false }, { tab: 'open', page: 1, aborted: false },
  ]);
  await page.evaluate(async () => {
    window.__releaseCrudReply!(2);
    window.__releaseCrudReply!(1);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(panel.getByRole('gridcell', { name: /Lumen \/ request 4/ })).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test('@m2 navigates nested categories with the keyboard and resets paging and scroll', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?crud=categories');
  const region = page.getByRole('region', { name: 'Arco migration' });
  const tabs = region.getByRole('tablist', { name: 'Categories', exact: true });
  const all = tabs.getByRole('tab', { name: /^All records/ });
  const open = tabs.getByRole('tab', { name: /^Open records/ });
  const closed = tabs.getByRole('tab', { name: /^Closed records/ });
  await expect(all).toHaveAttribute('aria-selected', 'true');
  await expect(all).toHaveAttribute('tabindex', '0');
  await expect(open).toHaveAttribute('tabindex', '-1');
  await region.getByRole('button', { name: 'Next page' }).click();
  const grid = region.getByRole('grid', { name: 'Invoices' });
  await expect(grid.getByRole('gridcell', { name: 'Northwind' })).toBeVisible();
  const scroller = grid.locator('[data-og-scroll]');
  await scroller.evaluate(element => { element.scrollTop = element.scrollHeight; });
  expect(await scroller.evaluate(element => element.scrollTop)).toBeGreaterThan(0);

  await all.press('ArrowRight');
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute('aria-selected', 'true');
  await expect(grid.getByRole('gridcell', { name: 'Lumen' })).toBeVisible();
  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBe(0);

  const children = region.getByRole('tablist', { name: /^Open records/ });
  const priority = children.getByRole('tab', { name: /^Priority/ });
  const standard = children.getByRole('tab', { name: /^Standard/ });
  await page.keyboard.press('Tab');
  await expect(priority).toBeFocused();
  await expect(priority).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('End');
  await expect(standard).toBeFocused();
  await expect(standard).toHaveAttribute('aria-selected', 'true');
  const panel = region.getByRole('tabpanel', { name: /^Standard/ });
  const id = await panel.getAttribute('id');
  expect(id).toBeTruthy();
  await expect(standard).toHaveAttribute('aria-controls', id!);
  await expect(open).toHaveAttribute('aria-controls', id!);
  await expect(panel.getByRole('gridcell', { name: 'Pillar' })).toBeVisible();
  await page.keyboard.press('Home');
  await expect(priority).toBeFocused();
  await expect(region.getByRole('tabpanel', { name: /^Priority/ })).toBeVisible();
  await all.press('End');
  await expect(closed).toBeFocused();
  await expect(closed).toHaveAttribute('aria-selected', 'true');
  await expect(children).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(all).toBeFocused();
  await expect(region.getByRole('tabpanel', { name: /^All records/ })).toBeVisible();
  await expect.poll(async () => (await calls(page))?.map(({ tab, page }) => [tab, page])).toEqual([
    ['all', 1], ['all', 2], ['open', 1], ['standard', 1], ['priority', 1], ['closed', 1], ['all', 1],
  ]);
});

test('@m2 keeps controlled selection during keyboard focus and starts a host category at page one', async ({ page }) => {
  await page.goto(host.replace('?crud', '?crud=categories'));
  const region = page.getByRole('region', { name: 'Ant migration' });
  const all = region.getByRole('tab', { name: 'All records' });
  const open = region.getByRole('tab', { name: 'Open records' });
  const sent = () => page.evaluate(() => window.categoryControl?.map(query => [query.activeTab, query.pagination.page]));
  await region.getByRole('button', { name: 'Next page' }).click();
  await expect(region.getByRole('gridcell', { name: 'Northwind' })).toBeVisible();
  await all.press('ArrowRight');
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute('aria-selected', 'false');
  await expect(all).toHaveAttribute('aria-selected', 'true');
  await expect(region.getByRole('tabpanel', { name: 'All records' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(region.getByRole('textbox', { name: 'Account' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(all).toBeFocused();
  expect(await sent()).toEqual([['all', 1], ['all', 2]]);

  await region.getByRole('button', { name: 'Change category from host' }).click();
  await expect(region.getByRole('tab', { name: 'Closed records' })).toHaveAttribute('aria-selected', 'true');
  await expect(region.getByRole('tabpanel', { name: 'Closed records' }).getByRole('gridcell', { name: 'Morrow' })).toBeVisible();
  await expect.poll(sent).toEqual([['all', 1], ['all', 2], ['closed', 1]]);
});
