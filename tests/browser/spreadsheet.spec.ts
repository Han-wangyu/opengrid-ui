import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';

function paste(grid: Locator, text: string) {
  return grid.evaluate((element, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, text);
}

test('@m3 pastes across 180 rows, refreshes sorted windows, and undoes after worker replay', async ({ page }) => {
  await page.goto('/benchmark/?sheet');
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  const revenue = (row: number) => grid.locator(`[data-og-row-index="${row}"] [data-og-col-id="revenue"]`);
  await expect(revenue(0)).toBeVisible();
  await grid.getByRole('button', { name: 'Revenue' }).click();
  await expect(revenue(0)).toHaveText('2');
  await revenue(0).click();
  await expect(revenue(0)).toHaveAttribute('data-og-selected', 'true');
  await paste(grid, Array.from({ length: 180 }, (_, index) => String(-90000 + index)).join('\r\n'));
  await expect(revenue(0)).toHaveText('-90000');
  await grid.locator('[data-og-scroll]').evaluate(element => { element.scrollTop = 2845; });
  await expect(revenue(179)).toHaveText('-89821');
  await page.getByRole('button', { name: 'Restart worker' }).click();
  await expect(revenue(179)).toHaveText('-89821');
  await grid.focus();
  await page.keyboard.press('Control+z');
  await page.getByRole('button', { name: 'First row' }).click();
  await expect(revenue(0)).toHaveText('2');
  await grid.focus();
  await page.keyboard.press('Control+Shift+z');
  await expect(revenue(0)).toHaveText('-90000');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('@m3 keeps an IME editor open and validates a whole paste before writing', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?sheet');
  const grid = page.getByRole('grid', { name: 'Editing fixture' });
  const first = grid.getByRole('gridcell', { name: 'Ada' });
  await first.dblclick();
  const editor = grid.getByRole('textbox', { name: 'Edit cell' });
  await expect(editor).toBeVisible();
  await editor.dispatchEvent('compositionstart');
  await editor.fill('中文输入');
  await editor.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229 });
  await expect(editor).toBeVisible();
  await editor.dispatchEvent('compositionend', { data: '中文输入' });
  await editor.press('Enter');
  await expect(grid.getByRole('gridcell', { name: '中文输入' })).toBeVisible();

  await grid.getByRole('gridcell', { name: '14' }).click();
  await paste(grid, '99\r\n-3');
  await expect(page.getByRole('alert')).toHaveText(/cannot be negative/);
  await expect(grid.getByRole('gridcell', { name: '14' })).toBeVisible();
  await expect(grid.getByRole('gridcell', { name: '28' })).toBeVisible();
});

test('@m3 fills drag selections, reports aggregates, and copies TSV', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/react17-arco262-ts4/dist/?sheet');
  const grid = page.getByRole('grid', { name: 'Editing fixture' });
  const scores = grid.locator('[role=gridcell][data-og-col-id=score]');
  await scores.nth(0).click();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.getByRole('status')).toHaveText(/Sum 42/);
  const fill = await grid.getByRole('button', { name: 'Fill selection' }).boundingBox();
  const fourth = await scores.nth(3).boundingBox();
  if (!fill || !fourth) throw new Error('Could not find spreadsheet drag targets');
  await page.mouse.move(fill.x + fill.width / 2, fill.y + fill.height / 2);
  await page.mouse.down();
  await page.mouse.move(fourth.x + fourth.width / 2, fourth.y + fourth.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(scores).toHaveText(['14', '28', '14', '28']);
  await expect(page.getByRole('status')).toHaveText(/Sum 84/);
  await scores.nth(0).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('14\r\n28\r\n14\r\n28');
});
