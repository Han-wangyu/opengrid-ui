import { expect, test } from '@playwright/test';

test('@m1 a 500k worker-backed grid reaches the last row and sorts from a native heading', async ({ page }) => {
  await page.goto('/benchmark/');
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  await expect(grid).toHaveAttribute('aria-rowcount', '500002');
  const first = grid.locator('[data-og-row-index="0"] [data-og-col-id="sequence"]');
  await expect(first).toHaveText('1');
  await expect(grid.getByRole('gridcell').last()).toBeVisible();
  expect(await grid.getByRole('gridcell').count()).toBeLessThan(350);
  await page.getByRole('button', { name: 'Last row' }).click();
  const last = grid.locator('[data-og-row-index="499999"] [data-og-col-id="sequence"]');
  await expect(last).toHaveText('500000');
  await expect(last).toBeInViewport();
  await page.getByRole('button', { name: 'First row' }).click();
  await expect(first).toHaveText('1');
  const scroll = grid.locator('[data-og-scroll]');
  await scroll.evaluate(element => { element.scrollLeft = 1050; });
  await expect(grid.locator('[data-og-col-id="metric-10"][role="columnheader"]')).toBeVisible();
  await expect(grid.locator('[data-og-col-id="metric-0"][role="columnheader"]')).toHaveCount(0);
  await expect(first).toBeInViewport();

  const revenue = grid.getByRole('columnheader', { name: 'Revenue' });
  const resize = revenue.getByRole('separator');
  await resize.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(resize).toHaveAttribute('aria-valuenow', '104');
  await revenue.getByRole('button', { name: 'Revenue' }).click();
  const firstRevenue = grid.locator('[data-og-row-index="0"] [data-og-col-id="revenue"]');
  await expect(firstRevenue).toHaveText('2');
  await expect(revenue).toHaveAttribute('aria-sort', 'ascending');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('@m5 compares both workers with the same dataset, sort and viewport commands', async ({ page }) => {
  await page.goto('/benchmark/?engine=compare');
  const js = page.getByRole('region', { name: 'JavaScript Worker' });
  const wasm = page.getByRole('region', { name: 'Rust/WASM Worker' });
  const grids = [js.getByRole('grid'), wasm.getByRole('grid')];
  const cell = (grid: (typeof grids)[number], row: number, column: string) =>
    grid.locator(`[data-og-row-index="${row}"] [data-og-col-id="${column}"]`);

  for (const grid of grids) {
    await expect(grid).toHaveAttribute('aria-rowcount', '500002');
    await expect(cell(grid, 0, 'sequence')).toHaveText('1');
  }
  await page.getByRole('button', { name: 'Both to last row' }).click();
  for (const grid of grids) await expect(cell(grid, 499_999, 'sequence')).toHaveText('500000');

  await page.getByRole('button', { name: 'Sort both by revenue' }).click();
  for (const grid of grids) {
    await expect(grid.getByRole('columnheader', { name: 'Revenue' })).toHaveAttribute('aria-sort', 'ascending');
    await expect(cell(grid, 0, 'revenue')).toHaveText('2');
  }
  for (const lane of [js, wasm]) {
    await expect(lane.locator('.metrics div').filter({ hasText: 'Column sort' }).locator('strong')).toHaveText(/\d+\.\d ms/);
  }
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('@m1 theme tokens, locale and portal mounts stay scoped in four themes', async ({ page }) => {
  await page.goto('/react19-arco266-antd529/dist/');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  for (const [design, locale] of [['Arco', 'zh-CN'], ['Ant Design', 'en-US']] as const) {
    const light = page.getByRole('region', { name: design + ' light', exact: true });
    const dark = page.getByRole('region', { name: design + ' dark', exact: true });
    const lightGrid = light.getByRole('grid');
    const darkGrid = dark.getByRole('grid');
    await expect(light.locator('[data-og-theme]').first()).toHaveAttribute('lang', locale);
    await expect(dark.locator('[data-og-theme]').first()).toHaveAttribute('lang', locale);
    const background = (element: Element) => getComputedStyle(element).backgroundColor;
    expect(await lightGrid.evaluate(background)).not.toEqual(await darkGrid.evaluate(background));
    await dark.getByRole('button', { name: 'Portal probe' }).hover();
    await expect(dark.getByText('Scoped tooltip', { exact: true })).toBeVisible();
    await expect(light.getByText('Scoped tooltip', { exact: true })).toHaveCount(0);
    await lightGrid.hover();
    await expect(dark.getByText('Scoped tooltip', { exact: true })).not.toBeVisible();
    for (const [mode, grid] of [['light', lightGrid], ['dark', darkGrid]] as const) {
      await expect(grid).toHaveScreenshot(`${design.toLowerCase().replaceAll(' ', '-')}-${mode}.png`, {
        animations: 'disabled', maxDiffPixelRatio: 0.015,
      });
    }
  }
});
