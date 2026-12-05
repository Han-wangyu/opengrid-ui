import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { paste } from './clipboard';

declare global {
  interface Window {
    shortPasteReads: number;
    pasteEdits: number;
  }
}

for (const engine of ['js', 'wasm']) {
  test(`@m3 leaves a ${engine} paste atomic after a short Worker window`, async ({ page }) => {
    await shortPaste(page, engine);
  });
}

async function shortPaste(page: Page, engine: string) {
  await page.addInitScript(() => {
    window.shortPasteReads = 0;
    window.pasteEdits = 0;
    window.Worker = class extends Worker {
      postMessage(message: { payload: { kind: string; query?: { rowRange: [number, number]; columnIds: string[] } } }, transfer?: Transferable[]) {
        const { kind, query } = message.payload;
        if (kind === 'edit') window.pasteEdits++;
        if (kind === 'window' && query?.rowRange[0] === 0 && query.rowRange[1] === 3
          && query.columnIds.length === 1 && query.columnIds[0] === 'revenue') {
          window.shortPasteReads++;
          message = { ...message, payload: { kind, query: { ...query, rowRange: [0, 2] } } };
        }
        super.postMessage(message, transfer ?? []);
      }
    };
  });
  await page.goto(`/benchmark/?sheet&engine=${engine}`);
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  const cells = [0, 1, 2].map(row => grid.locator(`[data-og-row-index="${row}"] [data-og-col-id="revenue"]`));
  await expect(cells[2]!).toBeVisible();
  const previous = await Promise.all(cells.map(cell => cell.textContent()));

  await cells[0]!.click();
  await paste(grid, '-881\r\n-882\r\n-883');
  await expect.poll(() => page.evaluate(() => window.shortPasteReads)).toBe(1);
  await expect(page.getByRole('alert')).toContainText('Edit source returned 2 rows for [0, 3)');
  expect(await page.evaluate(() => window.pasteEdits)).toBe(0);
  for (const [index, cell] of cells.entries()) await expect(cell).toHaveText(previous[index]!);

  await paste(grid, '-885');
  await expect(cells[0]!).toHaveText('-885');
  await grid.press('Control+z');
  await expect(cells[0]!).toHaveText(previous[0]!);
  expect(await page.evaluate(() => window.pasteEdits)).toBe(2);
}

test('@m3 copies and pastes an empty final spreadsheet row', async ({ page }) => {
  await page.addInitScript(() => {
    let text = '';
    Object.defineProperty(navigator, 'clipboard', { value: {
      async write(items: ClipboardItem[]) { text = await (await items[0]!.getType('text/plain')).text(); },
      async writeText(value: string) { text = value; },
      async readText() { return text; },
    } });
  });
  await page.goto('/react17-arco262-ts4/dist/?sheet');
  const grid = page.getByRole('grid', { name: 'Editing fixture' });
  const scores = grid.locator('[role=gridcell][data-og-col-id=score]');
  await scores.nth(1).click();
  await paste(grid, '');
  await expect(scores.nth(1)).toBeEmpty();

  await scores.first().click();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('14\r\n');

  await scores.nth(2).click();
  await paste(grid, await page.evaluate(() => navigator.clipboard.readText()));
  await expect(scores).toHaveText(['14', '', '14', '']);
  await grid.press('Control+z');
  await expect(scores).toHaveText(['14', '', '61', '4']);

  const name = grid.locator('[data-og-row-index="0"] [data-og-col-id="name"]');
  await name.click();
  await paste(grid, '"Unfinished"suffix');
  await expect(page.getByRole('alert')).toContainText('Unexpected character after quoted TSV field');
  await expect(name).toHaveText('Ada');
});
