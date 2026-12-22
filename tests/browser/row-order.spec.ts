import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

const route = '/react17-arco262-ts4/dist/?row-order=';
const grip = (grid: Locator, row: number) => grid.getByRole('gridcell', { name: new RegExp(`Row ${row}$`) })
  .getByRole('button', { name: 'Drag row' });
const readMoves = async (moves: Locator) => JSON.parse((await moves.textContent()) ?? 'null');

async function center(handle: Locator) {
  const box = await handle.boundingBox();
  if (!box) throw new Error('Row grip is outside the viewport');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function releaseOnRow(page: Page, grid: Locator) {
  await grid.evaluate(node => {
    const grid = node as HTMLElement & { dropRow?: number };
    const doc = grid.ownerDocument;
    doc.addEventListener('pointerup', event => {
      grid.dropRow = Number(doc.elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>('[data-og-row-index]')?.dataset.ogRowIndex);
    }, { once: true, capture: true });
  });
  await page.mouse.up();
  return grid.evaluate(node => Number((node as HTMLElement & { dropRow?: number }).dropRow));
}

test('@m4 moves rows with the keyboard or two grip activations and cancels a pick', async ({ page }) => {
  await page.goto(route + 'variable');
  const grid = page.getByRole('grid', { name: 'Reorder rows' });
  const order = page.getByLabel('Row order');
  const moves = page.getByLabel('Row moves');
  const first = grip(grid, 0);
  await first.focus();
  await page.keyboard.press('ArrowDown');
  await expect(order).toHaveText('1,0,2,3,4');
  await expect(first).toBeFocused();
  await expect.poll(() => readMoves(moves)).toEqual([[{ id: 0, index: 0 }, { id: 1, index: 1 }]]);
  await page.keyboard.press('ArrowUp');
  await expect(order).toHaveText('0,1,2,3,4');

  await first.focus();
  await page.keyboard.press('Space');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(order).toHaveText('0,1,2,3,4');

  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await grip(grid, 3).click();
  await expect(order).toHaveText('1,2,3,0,4');
  await expect.poll(async () => (await readMoves(moves)).at(-1)).toEqual([{ id: 0, index: 0 }, { id: 3, index: 3 }]);
});

for (const mode of ['scaled', 'source']) {
  test(`@m4 drops a ${mode} row after its origin leaves the half-million-row viewport`, async ({ page }) => {
    await page.goto(route + mode);
    const grid = page.getByRole('grid', { name: 'Reorder rows' });
    const scroll = grid.locator('[data-og-scroll]');
    const bottom = await grid.locator('[data-og-pinned-row=bottom]').evaluate(node => node.getBoundingClientRect().top - 6);
    const first = grip(grid, 0);
    await expect(first).toBeVisible();
    await grid.getByRole('gridcell', { name: /Row 0$/ }).click();
    const start = await center(first);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, bottom);
    await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBeGreaterThan(500);
    await expect(first).toHaveCount(0);
    await page.mouse.move(start.x, bottom - 100);
    const destination = await releaseOnRow(page, grid);
    expect(destination).toBeGreaterThan(24);
    await expect.poll(() => readMoves(page.getByLabel('Row moves')))
      .toEqual([[{ id: 0, index: 0 }, { id: destination, index: destination }]]);
    await expect(grid.locator(`[data-og-row-index="${destination}"]`)).toContainText('Row 0');
    await expect(page.getByLabel('Row order')).toHaveText('1,2,3,4,5');
  });
}

test('@m4 drag scrolls upward after picking the last row on the scaled track', async ({ page }) => {
  await page.goto(route + 'scaled');
  const grid = page.getByRole('grid', { name: 'Reorder rows' });
  const scroll = grid.locator('[data-og-scroll]');
  await page.getByRole('button', { name: 'End of rows' }).click();
  const handle = grip(grid, 499_999);
  await expect(handle).toBeInViewport();
  const start = await center(handle);
  const edge = await grid.locator('.og-sticky-top').evaluate(node => node.getBoundingClientRect().bottom + 6);
  const before = await scroll.evaluate(node => node.scrollTop);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, edge);
  await expect.poll(async () => before - await scroll.evaluate(node => node.scrollTop)).toBeGreaterThan(500);
  await expect(handle).toHaveCount(0);
  await page.mouse.move(start.x, edge + 95);
  const destination = await releaseOnRow(page, grid);
  expect(destination).toBeLessThan(499_975);
  await expect.poll(() => readMoves(page.getByLabel('Row moves')))
    .toEqual([[{ id: 499_999, index: 499_999 }, { id: destination, index: destination }]]);
  await expect(grid.locator(`[data-og-row-index="${destination}"]`)).toContainText('Row 499999');
});

test('@m4 moves rows past expanded details while keeping nested reordering independent', async ({ page }) => {
  await page.goto(route + 'nested');
  const master = page.getByRole('grid', { name: 'Reorder rows' });
  const detail = page.getByRole('grid', { name: 'Detail rows' });
  await grip(detail, 101).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByLabel('Child order')).toHaveText('102,101,103');
  await expect(page.getByLabel('Row moves')).toHaveText('[]');
  await grip(master, 1).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByLabel('Row order')).toHaveText('0,2,1,3,4');
  await expect.poll(() => readMoves(page.getByLabel('Row moves'))).toEqual([[{ id: 1, index: 1 }, { id: 2, index: 3 }]]);
});

test('@m4 Escape cancels row dragging after the originating handle unmounts', async ({ page }) => {
  await page.goto(route + 'scaled');
  const grid = page.getByRole('grid', { name: 'Reorder rows' });
  const scroll = grid.locator('[data-og-scroll]');
  const handle = grip(grid, 0);
  const start = await center(handle);
  const edge = await grid.locator('[data-og-pinned-row=bottom]').evaluate(node => node.getBoundingClientRect().top - 6);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, edge);
  await expect.poll(() => scroll.evaluate(node => node.scrollTop)).toBeGreaterThan(500);
  await expect(handle).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(grid.getByRole('status')).toHaveText('Row move cancelled.');
  await page.mouse.up();
  await expect(page.getByLabel('Row moves')).toHaveText('[]');
});

test('@m4 drops an outstanding row move when the source view changes during a drag', async ({ page }) => {
  await page.goto(route + 'source');
  const grid = page.getByRole('grid', { name: 'Reorder rows' });
  await expect(grip(grid, 0)).toBeVisible();
  const start = await center(grip(grid, 0));
  const target = await center(grip(grid, 2));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y);
  await page.getByRole('button', { name: 'Rotate view' }).evaluate(button => (button as HTMLButtonElement).click());
  await expect(page.getByLabel('Row order')).toHaveText('1,2,3,4,5');
  await page.mouse.up();
  await expect(page.getByLabel('Row moves')).toHaveText('[]');
});

test.describe('Touch row handles', () => {
  test.use({ hasTouch: true });

  test('@m4 moves a row with two taps', async ({ page }) => {
    await page.goto(route + 'variable');
    const grid = page.getByRole('grid', { name: 'Reorder rows' });
    await grip(grid, 0).tap();
    await expect(grip(grid, 0)).toHaveAttribute('aria-pressed', 'true');
    await grip(grid, 2).tap();
    await expect(page.getByLabel('Row order')).toHaveText('1,2,0,3,4');
  });
});
