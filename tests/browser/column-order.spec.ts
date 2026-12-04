import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

const fixture = '/react17-arco262-ts4/dist/?column-order';
const header = (grid: Locator, id: string) => grid.locator(`[role="columnheader"][data-og-col-id="${id}"]`);
const grip = (grid: Locator, id: string) => header(grid, id).getByRole('button', { name: /^Move / });
const body = (grid: Locator) => grid.locator('[data-og-row-index="0"]').getByRole('gridcell');

test('@m1 keeps grouped header indices and both pins across a wide horizontal window', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?wide-columns');
  const grid = page.getByRole('grid', { name: 'Wide grid' });
  const scroll = grid.locator('[data-og-scroll]');
  await expect(grid).toHaveAttribute('aria-colcount', '2002');
  await expect(header(grid, 'field-0')).toBeVisible();

  await scroll.evaluate(element => { element.scrollLeft = 90_300; });
  await expect(header(grid, 'field-903')).toBeVisible();
  await expect(header(grid, 'field-900')).toHaveCount(0);
  await expect(header(grid, 'group-45')).toHaveAttribute('aria-colindex', '902');
  await expect(header(grid, 'group-45')).toHaveAttribute('aria-colspan', '20');
  await expect(body(grid).filter({ hasText: /^903$/ })).toHaveAttribute('aria-colindex', '905');

  await scroll.evaluate(element => { element.scrollLeft = element.scrollWidth; });
  await expect(header(grid, 'field-1999')).toBeVisible();
  await expect(header(grid, 'field-903')).toHaveCount(0);
  await expect(header(grid, 'first')).toBeInViewport();
  await expect(header(grid, 'last')).toBeInViewport();
  await expect(body(grid).filter({ hasText: /^1999$/ })).toHaveAttribute('aria-colindex', '2001');
  expect(await body(grid).count()).toBeLessThan(12);
});

async function startDrag(page: Page, source: Locator, target: Locator, at: number) {
  const from = (await source.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width * at, to.y + to.height / 2, { steps: 12 });
}

test('@m1 reorders header groups as a unit and leaves pinning, sort and resize on their own controls', async ({ page }) => {
  await page.goto(fixture);
  const grid = page.getByRole('grid', { name: 'Invoices' });
  await expect(body(grid)).toHaveText(['A-104', 'East', 'Lumen', '230', '2', 'Paid']);
  await expect(header(grid, 'id').getByRole('button')).toHaveCount(0);

  await startDrag(page, grip(grid, 'client'), header(grid, 'metrics'), 0.9);
  await expect(header(grid, 'metrics')).toHaveAttribute('data-og-col-drop', 'after');
  await page.mouse.up();
  await expect(body(grid)).toHaveText(['A-104', '230', '2', 'East', 'Lumen', 'Paid']);
  await expect(header(grid, 'client')).toHaveAttribute('aria-colindex', '4');
  await expect(header(grid, 'client')).toHaveAttribute('aria-colspan', '2');
  await expect(grid.getByRole('status')).toHaveText('Client moved after Metrics.');
  await expect(header(grid, 'id')).toHaveAttribute('data-og-pinned', 'left');
  await expect(header(grid, 'state')).toHaveAttribute('data-og-pinned', 'right');

  const amount = header(grid, 'amount');
  await amount.getByRole('button', { name: 'Amount', exact: true }).click();
  await expect(amount).toHaveAttribute('aria-sort', 'ascending');
  const resizer = amount.getByRole('separator');
  const box = (await resizer.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 16, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(resizer).toHaveAttribute('aria-valuenow', '140');
  await expect(amount).toHaveAttribute('aria-colindex', '2');

  await startDrag(page, grip(grid, 'amount'), header(grid, 'state'), 0.9);
  await expect(grid.locator('[data-og-col-drop]')).toHaveCount(0);
  await page.mouse.up();
  await expect(body(grid)).toHaveText(['A-104', '230', '2', 'East', 'Lumen', 'Paid']);

  const origin = (await grip(grid, 'amount').boundingBox())!;
  await startDrag(page, grip(grid, 'amount'), header(grid, 'units'), 0.9);
  await expect(header(grid, 'units')).toHaveAttribute('data-og-col-drop', 'after');
  await page.keyboard.press('Escape');
  await page.mouse.move(origin.x + origin.width / 2, origin.y + origin.height / 2);
  await page.mouse.up();
  await expect(grid.locator('[data-og-col-dragging], [data-og-col-drop]')).toHaveCount(0);
  await expect(grip(grid, 'amount')).toHaveAttribute('aria-pressed', 'false');
  await expect(body(grid)).toHaveText(['A-104', '230', '2', 'East', 'Lumen', 'Paid']);
});

test('@m1 waits for a controlled order and retains keyboard focus after the host applies it', async ({ page }) => {
  await page.goto(fixture + '=controlled');
  const grid = page.getByRole('grid', { name: 'Invoices' });
  const account = grip(grid, 'account');
  await account.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[aria-label="Proposed order"]')).toHaveText('id,client,account,region,metrics,amount,units,state');
  await expect(body(grid)).toHaveText(['A-104', 'East', 'Lumen', '230', '2', 'Paid']);
  await expect(grid.getByRole('status')).toBeEmpty();

  await page.getByLabel('Apply column changes').check();
  await account.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(body(grid)).toHaveText(['A-104', 'Lumen', 'East', '230', '2', 'Paid']);
  await expect(account).toBeFocused();
  await expect(grid.getByRole('status')).toHaveText('Account moved before Region.');
  await page.keyboard.press('ArrowRight');
  await expect(body(grid)).toHaveText(['A-104', 'East', 'Lumen', '230', '2', 'Paid']);
  await expect(account).toBeFocused();

  await page.keyboard.press('ArrowLeft');
  await page.getByRole('button', { name: 'Reset column order' }).click();
  await expect(body(grid)).toHaveText(['A-104', 'East', 'Lumen', '230', '2', 'Paid']);
});

test.describe('touch reorder', () => {
  test.use({ hasTouch: true });

  test('@m1 moves a leaf by tapping two grips or dragging with a touch pointer', async ({ page, context }) => {
    await page.goto(fixture);
    const grid = page.getByRole('grid', { name: 'Invoices' });
    const account = grip(grid, 'account');
    const region = grip(grid, 'region');
    await account.tap();
    await expect(account).toHaveAttribute('aria-pressed', 'true');
    await expect(region).toHaveAttribute('data-og-col-pick-target', 'true');
    await region.tap();
    await expect(account).toHaveAttribute('aria-pressed', 'false');
    await expect(body(grid)).toHaveText(['A-104', 'Lumen', 'East', '230', '2', 'Paid']);
    const source = (await account.boundingBox())!;
    const destination = (await header(grid, 'region').boundingBox())!;
    const session = await context.newCDPSession(page);
    const origin = { x: source.x + source.width / 2, y: source.y + source.height / 2 };
    const target = { x: destination.x + destination.width - 15, y: origin.y };
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', touchPoints: { x: number; y: number }[]) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints });
    await touch('touchStart', [origin]);
    await touch('touchMove', [target]);
    await expect(header(grid, 'region')).toHaveAttribute('data-og-col-drop', 'after');
    await touch('touchCancel', []);
    await expect(grid.locator('[data-og-col-drop]')).toHaveCount(0);
    await expect(body(grid)).toHaveText(['A-104', 'Lumen', 'East', '230', '2', 'Paid']);

    await touch('touchStart', [origin]);
    await touch('touchMove', [target]);
    await expect(header(grid, 'region')).toHaveAttribute('data-og-col-drop', 'after');
    await touch('touchEnd', []);
    await expect(body(grid)).toHaveText(['A-104', 'East', 'Lumen', '230', '2', 'Paid']);
  });
});

test('@m1 auto-scrolls a 500k Worker grid during column drag after the grip unmounts', async ({ page }) => {
  await page.goto('/benchmark/?sheet');
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  const scroll = grid.locator('[data-og-scroll]');
  const row = (index: number) => grid.locator(`[data-og-row-index="${index}"]`);
  const first = grip(grid, 'metric-0');
  await expect(first).toBeVisible();
  await expect(row(0).locator('[data-og-col-id="sequence"]')).toHaveText('1');
  await row(1).locator('[data-og-col-id="metric-0"]').click();
  const statistics = page.locator('.og-sheet-status');
  await expect(statistics.getByText('Sum 2', { exact: true })).toBeVisible();
  const from = (await first.boundingBox())!;
  const fixed = (await header(grid, 'revenue').boundingBox())!;
  const y = from.y + from.height / 2;
  await page.mouse.move(from.x + from.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(fixed.x - 8, y, { steps: 10 });
  await expect.poll(() => scroll.evaluate(el => el.scrollLeft)).toBeGreaterThan(1_000);
  await expect(first).toHaveCount(0);

  const dropX = fixed.x - 150;
  await page.mouse.move(dropX, y, { steps: 8 });
  const marker = grid.locator('[data-og-col-drop]');
  await expect.poll(async () => {
    const box = await marker.boundingBox();
    return box !== null && box.x <= dropX && dropX < box.x + box.width;
  }).toBe(true);
  const anchor = (await marker.getAttribute('data-og-col-id'))!;
  const side = await marker.getAttribute('data-og-col-drop');
  await page.mouse.up();
  const moved = header(grid, 'metric-0');
  await expect(moved).toBeInViewport();
  const index = Number(await header(grid, anchor).getAttribute('aria-colindex')) + (side === 'after' ? 1 : -1);
  await expect(moved).toHaveAttribute('aria-colindex', String(index));
  await expect(row(0).locator('[data-og-col-id="metric-0"]')).toHaveAttribute('aria-colindex', String(index));
  await expect(statistics.getByText('Sum 3', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Last row' }).click();
  await expect(row(499_999).locator('[data-og-col-id="sequence"]')).toHaveText('500000');
  await expect(row(499_999).locator('[data-og-col-id="metric-0"]')).toHaveText(String((499_999 * 2) % 997));
  await page.getByRole('button', { name: 'First row' }).click();
  await header(grid, 'revenue').getByRole('button', { name: 'Revenue', exact: true }).click();
  await expect(header(grid, 'revenue')).toHaveAttribute('aria-sort', 'ascending');
  await expect(row(0).locator('[data-og-col-id="revenue"]')).toHaveText('2');
});
