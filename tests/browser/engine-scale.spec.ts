import { expect, test } from '@playwright/test';

for (const backend of ['js', 'wasm']) {
  test(`@m4 sorts and filters five million rows in the ${backend} Worker`, async ({ page }) => {
    await page.goto(`/react17-arco262-ts4/dist/?engine-scale=5000000&backend=${backend}`);
    const grid = page.getByRole('grid', { name: 'Numeric scores' });
    const scroll = grid.locator('[data-og-scroll]');
    const score = (row: number) => grid.locator(`[data-og-row-index="${row}"] [data-og-col-id="score"]`);
    const goTo = (end: boolean) => scroll.evaluate((element, end) => { element.scrollTop = end ? element.scrollHeight : 0; }, end);
    await expect(score(0)).toHaveText('37');
    expect(page.workers()).toHaveLength(1);
    if (backend === 'wasm') expect(page.workers()[0]!.url()).toContain('wasm-worker');

    await page.getByRole('button', { name: 'Sort scores' }).click();
    await expect(score(0)).toHaveText('0');
    await expect(score(1)).toHaveText('1');
    await goTo(true);
    await expect(score(4_999_998)).toHaveText('4999998');
    await expect(score(4_999_999)).toBeInViewport();
    await expect(score(4_999_999)).toHaveText('4999999');

    await goTo(false);
    await expect(score(0)).toHaveText('0');
    await page.getByRole('button', { name: 'Filter scores' }).click();
    await expect(grid).toHaveAttribute('aria-rowcount', '100001');
    await expect(score(0)).toHaveText('23');
    await expect(score(1)).toHaveText('73');
    await goTo(true);
    await expect(score(99_998)).toHaveText('4999923');
    await expect(score(99_999)).toHaveText('4999973');

    await goTo(false);
    await expect(score(0)).toHaveText('23');
    await page.getByRole('button', { name: 'Sort descending' }).click();
    await expect(grid).toHaveAttribute('aria-rowcount', '5000001');
    await expect(score(0)).toHaveText('4999999');
    await expect(score(1)).toHaveText('4999998');
    expect(await grid.getByRole('gridcell').count()).toBeLessThan(100);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
