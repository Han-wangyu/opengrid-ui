import { expect, test } from '@playwright/test';

for (const { fixture, flavor } of [
  { fixture: 'react17-arco262-ts4', flavor: 'arco' },
  { fixture: 'react19-arco266-antd529', flavor: 'antd' },
]) {
  test('@m2 waits for one initial query across a ' + flavor + ' provider change', async ({ page }) => {
    const pagination = { page: 2, pageSize: 5 };
    const params = new URLSearchParams({
      'query-startup': flavor, 'startup.page': JSON.stringify(pagination), 'startup.tab': '"linked"',
    });
    await page.goto('/' + fixture + '/dist/?' + params);
    const state = () => page.evaluate(() => window.queryStartup);
    await expect.poll(async () => (await state())?.restores).toBe(1);
    const originalLength = await page.evaluate(() => history.length);
    const tab = page.getByRole('tab', { name: /Open records/ });
    const grid = page.getByRole('grid', { name: 'Startup query' });
    await page.getByRole('button', { name: 'Connect remote provider' }).click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(await state()).toEqual({ restores: 1, requests: [], counts: [] });
    expect(new URL(page.url()).searchParams.get('startup.tab')).toBe('"linked"');

    await page.getByRole('button', { name: 'Restore saved search' }).click();
    await expect(grid.getByRole('gridcell', { name: 'Result ready 2' })).toBeVisible();
    const filters = [{ id: 'description', values: ['Open'] }];
    const sorting = [{ id: 'description', desc: true }];
    expect(await state()).toEqual({
      restores: 1, requests: [{ activeTab: 'ready', pagination, filters, sorting }], counts: [filters],
    });
    const actual = new URL(page.url()).searchParams;
    expect(actual.get('startup.tab')).toBe('"ready"');
    expect(actual.get('startup.page')).toBe(JSON.stringify(pagination));
    expect(actual.get('startup.filters')).toBe(JSON.stringify(filters));
    expect(actual.get('startup.sort')).toBe(JSON.stringify(sorting));
    expect(await page.evaluate(() => history.length)).toBe(originalLength);
  });
}
