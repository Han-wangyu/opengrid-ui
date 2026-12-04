import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';

function activeCell(grid: Locator) {
  return grid.evaluate(element => {
    const id = element.getAttribute('aria-activedescendant');
    const cell = id && document.getElementById(id);
    if (!cell || !element.contains(cell)) return null;
    const bounds = cell.getBoundingClientRect();
    const top = element.querySelector('.og-sticky-top')!.getBoundingClientRect().bottom;
    const bottom = element.querySelector('.og-rows-bottom')!.getBoundingClientRect().top;
    return {
      row: cell.closest('[data-og-row-index]')?.getAttribute('data-og-row-index'),
      role: cell.getAttribute('role'),
      text: cell.textContent,
      topGap: bounds.top - top,
      bottomGap: bottom - bounds.bottom,
    };
  });
}

for (const mode of ['fixed', 'variable']) {
  test(`@m3 reveals the active ${mode}-height row past sticky rows`, async ({ page }) => {
    await page.goto(`/react17-arco262-ts4/dist/?keyboard-window=${mode}`);
    const grid = page.getByRole('grid', { name: 'Keyboard window' });
    const scroll = grid.locator('[data-og-scroll]');
    await page.keyboard.press('Tab');
    await expect(grid).toBeFocused();
    await expect.poll(() => activeCell(grid)).toMatchObject({ row: '1', role: 'gridcell', text: 'Row 1, field 0' });

    await page.keyboard.press('ArrowDown');
    await expect.poll(() => activeCell(grid)).toMatchObject({ row: '2', role: 'gridcell', text: 'Row 2, field 0' });
    await expect.poll(async () => Math.abs((await activeCell(grid))!.bottomGap)).toBeLessThanOrEqual(1);

    await scroll.evaluate(async element => {
      element.scrollTop = 51;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => activeCell(grid)).toMatchObject({ row: '1', role: 'gridcell', text: 'Row 1, field 0' });
    await expect.poll(async () => Math.abs((await activeCell(grid))!.topGap)).toBeLessThanOrEqual(1);
    await expect(grid).toBeFocused();
  });
}

test('@m3 keeps the active cell in view when navigating a half-million rows', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?keyboard-window=scaled');
  const grid = page.getByRole('grid', { name: 'Keyboard window' });
  await page.keyboard.press('Tab');
  await expect(grid).toBeFocused();
  await page.keyboard.press('Control+End');
  await expect.poll(() => activeCell(grid)).toMatchObject({ row: '499999', role: 'gridcell', text: 'Right 499999' });
  await expect.poll(async () => Math.abs((await activeCell(grid))!.bottomGap)).toBeLessThanOrEqual(1);

  for (let row = 499_998; row >= 499_994; row--) {
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => activeCell(grid)).toMatchObject({ row: String(row), role: 'gridcell' });
    await expect.poll(async () => (await activeCell(grid))!.topGap).toBeGreaterThanOrEqual(-0.5);
  }

  await page.keyboard.press('Control+Home');
  await expect.poll(() => activeCell(grid)).toMatchObject({ row: '0', role: 'gridcell', text: 'Left 0', topGap: 0 });
  await expect(grid).toBeFocused();
});
