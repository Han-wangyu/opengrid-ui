import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';

async function center(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Drag origin is outside the grid');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

for (const engine of ['js', 'wasm']) {
  test(`@m3 fills across virtual ${engine} rows with a stationary pointer and undoes the batch`, async ({ page }) => {
    await page.goto(`/benchmark/?sheet&engine=${engine}`);
    const grid = page.getByRole('grid', { name: 'Benchmark grid' });
    const scroll = grid.locator('[data-og-scroll]');
    const revenue = (row: number) => grid.locator(`[data-og-row-index="${row}"] [data-og-col-id="revenue"]`);
    await expect(revenue(0)).toBeVisible();
    const first = await revenue(0).textContent();
    await scroll.evaluate(node => { node.scrollTop = 350; });
    await expect(revenue(24)).toBeVisible();
    const original = await revenue(24).textContent();
    await scroll.evaluate(node => { node.scrollTop = 0; });
    await revenue(0).click();
    const handle = await center(revenue(0).getByRole('button', { name: 'Fill selection' }));
    const cell = await center(revenue(0));
    const edge = await scroll.evaluate(node => node.getBoundingClientRect().top + node.clientTop + node.clientHeight - 8);
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(cell.x, edge);
    await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBeGreaterThan(500);
    await expect(revenue(0)).toHaveCount(0);
    await page.mouse.move(cell.x, edge - 120);
    const preview = grid.locator('[data-og-col-id="revenue"][data-og-fill]').first();
    await expect(preview).toBeAttached();
    const row = await preview.evaluate(node => Number(node.closest('[data-og-row-index]')!.getAttribute('data-og-row-index')));
    expect(row).toBeGreaterThan(24);
    await page.mouse.up();
    await expect(grid).toBeFocused();
    await scroll.evaluate(node => { node.scrollTop = 350; });
    await expect(revenue(24)).toHaveText(first!);
    await page.keyboard.press('Control+z');
    await expect(revenue(24)).toHaveText(original!);
    await page.keyboard.press('Control+Shift+z');
    await expect(revenue(24)).toHaveText(first!);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

test('@m3 keeps dragging a selection after the starting column leaves the virtual window', async ({ page }) => {
  await page.goto('/benchmark/?sheet&engine=js');
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  const scroll = grid.locator('[data-og-scroll]');
  const metric = (column: number) => grid.locator(`[data-og-row-index="0"] [data-og-col-id="metric-${column}"]`);
  await expect(metric(0)).toBeVisible();
  const start = await center(metric(0));
  const rightPane = await grid.locator('[data-og-row-index="0"] [data-og-col-id="revenue"]').boundingBox();
  if (!rightPane) throw new Error('The fixed right column is outside the grid');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(rightPane.x - 8, start.y);
  await expect.poll(() => scroll.evaluate(node => node.scrollLeft)).toBeGreaterThan(700);
  await expect(metric(0)).toHaveCount(0);
  await page.mouse.move(rightPane.x - 150, start.y);
  const selected = grid.locator('[data-og-row-index="0"] [data-og-col-id^="metric-"][aria-selected="true"]').first();
  await expect(selected).toBeAttached();
  const column = Number((await selected.getAttribute('data-og-col-id'))!.slice('metric-'.length));
  expect(column).toBeGreaterThan(0);
  await page.mouse.up();
  const stopped = await scroll.evaluate(node => node.scrollLeft);
  await expect(metric(column)).toHaveAttribute('aria-selected', 'true');
  await scroll.evaluate(node => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  expect(await scroll.evaluate(node => node.scrollLeft)).toBe(stopped);
});

test('@m3 scrolls variable rows between sticky panes and returns to the original selected cell', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?keyboard-window=variable');
  const grid = page.getByRole('grid', { name: 'Keyboard window' });
  const scroll = grid.locator('[data-og-scroll]');
  const field = (row: number) => grid.locator(`[data-og-row-index="${row}"] [data-og-col-id="field-0"]`);
  const start = await center(field(0));
  const top = await grid.locator('.og-sticky-top').evaluate(node => node.getBoundingClientRect().bottom + 6);
  const bottom = await grid.locator('.og-rows-bottom').evaluate(node => node.getBoundingClientRect().top - 6);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, bottom);
  await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBeGreaterThan(420);
  await expect(field(0)).toHaveCount(0);
  await page.mouse.move(start.x, top);
  await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBe(0);
  await page.mouse.up();
  await expect(field(0)).toHaveAttribute('aria-selected', 'true');
  await expect(field(1)).toHaveAttribute('aria-selected', 'false');
});

test('@m3 cancels an edge fill on Escape before applying any edit', async ({ page }) => {
  await page.goto('/benchmark/?sheet&rows=50000');
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  const scroll = grid.locator('[data-og-scroll]');
  const revenue = (row: number) => grid.locator(`[data-og-row-index="${row}"] [data-og-col-id="revenue"]`);
  await expect(revenue(0)).toBeVisible();
  await scroll.evaluate(node => { node.scrollTop = 24 * 36; });
  await expect(revenue(24)).toBeVisible();
  const original = await revenue(24).textContent();
  await page.getByRole('button', { name: 'First row' }).click();
  await revenue(0).click();
  const handle = await center(revenue(0).getByRole('button', { name: 'Fill selection' }));
  const cell = await center(revenue(0));
  const edge = await scroll.evaluate(node => node.getBoundingClientRect().top + node.clientTop + node.clientHeight - 8);
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(cell.x, edge);
  await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBeGreaterThan(550);
  await expect(grid.locator('[data-og-fill]').first()).toBeAttached();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(grid.locator('[data-og-fill]')).toHaveCount(0);
  await scroll.evaluate(node => { node.scrollTop = 24 * 36; });
  await expect(revenue(24)).toHaveText(original!);
});
