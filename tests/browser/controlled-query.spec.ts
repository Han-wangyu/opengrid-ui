import { expect, test } from '@playwright/test';

for (const { fixture, flavor, first, second } of [
  { fixture: 'react17-arco262-ts4', flavor: 'arco', first: 'category', second: 'page' },
  { fixture: 'react19-arco266-antd529', flavor: 'antd', first: 'page', second: 'category' },
]) {
  test('@m2 commits one controlled query when the ' + flavor + ' host accepts the ' + first + ' first', async ({ page }) => {
    await page.goto('/' + fixture + '/dist/?controlled-query=' + flavor);
    const fullQuery = (tab: string, page: number) => [
      tab, { page, pageSize: 2 },
    ];
    const requests = () => page.evaluate(() => window.controlledQueryRequests?.map(query =>
      [query.activeTab, query.pagination]));
    const initial = [fullQuery('all', 3)];
    const tabs = page.getByRole('tablist', { name: 'Categories' });
    const all = tabs.getByRole('tab', { name: 'All records' });
    const open = tabs.getByRole('tab', { name: 'Open records' });
    const grid = page.getByRole('grid', { name: 'Controlled query' });
    const accept = (field: string) => page.getByRole('button', { name: 'Accept ' + field });
    const urlQuery = () => page.evaluate(() => {
      const params = new URL(location.href).searchParams;
      return [JSON.parse(params.get('atomic.tab')!), JSON.parse(params.get('atomic.page')!)];
    });
    const historyLength = () => page.evaluate(() => window.history.length);

    await expect(grid.getByRole('gridcell', { name: 'Result all 3' })).toBeVisible();
    const originalLength = await historyLength();
    await open.click();
    await expect(accept(second)).toBeEnabled();
    await accept(first).click();
    await expect(accept(first)).toBeDisabled();
    await expect(accept(second)).toBeEnabled();
    await expect(all).toHaveAttribute('aria-selected', 'true');
    await expect(grid.getByRole('gridcell', { name: 'Result all 3' })).toBeVisible();
    expect(await requests()).toEqual(initial);
    expect(await urlQuery()).toEqual(initial[0]);
    expect(await historyLength()).toBe(originalLength);

    await accept(second).click();
    await expect(open).toHaveAttribute('aria-selected', 'true');
    await expect(grid.getByRole('gridcell', { name: 'Result open 1' })).toBeVisible();
    expect(await requests()).toEqual([...initial, fullQuery('open', 1)]);
    expect(await urlQuery()).toEqual(fullQuery('open', 1));
    expect(await historyLength()).toBe(originalLength + 1);
  });
}

test('@m2 keeps a partial controlled confirmation during unrelated browser history replay', async ({ page }) => {
  await page.goto('/react19-arco266-antd529/dist/?controlled-query=antd');
  const grid = page.getByRole('grid', { name: 'Controlled query' });
  const acceptTab = page.getByRole('button', { name: 'Accept category' });
  const acceptPage = page.getByRole('button', { name: 'Accept page' });
  await expect(grid.getByRole('gridcell', { name: 'Result all 3' })).toBeVisible();
  await page.evaluate(() => {
    const url = new URL(location.href);
    url.searchParams.set('drawer', 'details');
    history.pushState(history.state, '', url);
  });
  await page.getByRole('tab', { name: 'Open records' }).click();
  await acceptTab.click();
  await expect(acceptTab).toBeDisabled();
  await expect(acceptPage).toBeEnabled();
  await page.goBack();
  await expect(page).not.toHaveURL(/drawer=/);
  await acceptPage.click();
  await expect(grid.getByRole('gridcell', { name: 'Result open 1' })).toBeVisible();
  expect(await page.evaluate(() => window.controlledQueryRequests?.map(query => [query.activeTab, query.pagination.page])))
    .toEqual([['all', 3], ['open', 1]]);
  await expect(acceptTab).toBeDisabled();
});
