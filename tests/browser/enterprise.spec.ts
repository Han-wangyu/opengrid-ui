import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test('@m4 expands trees and details, pins summary rows, and merges or drags cells', async ({ page }) => {
  await page.goto('/react19-arco266-antd529/dist/?enterprise');
  const tree = page.getByRole('treegrid', { name: 'Regional hierarchy' });
  await expect(tree.locator('[data-og-pinned-row=top]')).toContainText('Quarter target');
  await expect(tree.locator('[data-og-pinned-row=bottom]')).toContainText('Quarter total');
  await tree.getByRole('row', { name: /Regional accounts/ }).getByRole('button', { name: 'Expand row' }).click();
  await expect(tree.getByText('Detail for Regional accounts')).toBeVisible();
  const asia = tree.getByRole('row', { name: /Asia/ });
  await expect(asia).toHaveAttribute('aria-level', '2');
  await expect(asia).toHaveCSS('height', '66px');
  await tree.getByRole('row', { name: /Regional accounts/ }).getByRole('button', { name: 'Collapse row' }).click();
  await expect(asia).toHaveCount(0);

  const merge = page.getByRole('grid', { name: 'Merged rows' });
  const area = merge.locator('[aria-colspan="2"][aria-rowspan="2"]');
  await expect(area).toHaveText('East');
  const source = merge.getByRole('row', { name: /Platform accounts/ });
  const target = merge.getByRole('row', { name: /Asia/ });
  await source.getByRole('button', { name: 'Drag row' }).dragTo(target.getByRole('gridcell', { name: /Asia/ }));
  await expect(merge.locator('[data-og-row-index="0"]')).toContainText('Platform accounts');
});

test('@m4 preserves the pinned hit targets, focus, and edit anchor of a virtualized merge', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?merged-window');
  const grid = page.getByRole('grid', { name: 'Merged window' });
  const scroll = grid.locator('[data-og-scroll]');
  const merge = grid.locator('[role=gridcell][aria-rowspan="25"]');
  await expect(merge).toHaveText('Row 2, field 1');
  const originalId = await merge.getAttribute('id');
  expect(originalId).toBeTruthy();
  await expect(grid).toHaveAttribute('aria-activedescendant', originalId!);

  await scroll.evaluate(element => { element.scrollTop = 390; element.scrollLeft = 700; });
  await expect(grid.locator('[role=row][data-og-row-index="2"]')).toHaveCount(0);
  await expect(grid.locator('[role=columnheader][data-og-col-id="field-1"]')).toHaveCount(0);
  const targets = await grid.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return [45, 250, rect.width - 48].map(x => document.elementFromPoint(rect.left + x, rect.top + 90)
      ?.closest('[role=gridcell]')?.getAttribute('data-og-col-id'));
  });
  expect(targets).toEqual(['left', 'field-1', 'right']);
  await expect(merge).toHaveAttribute('id', originalId!);
  await expect(merge).toHaveAttribute('aria-rowindex', '4');
  await expect(merge).toHaveAttribute('aria-colindex', '3');
  await expect(merge).toHaveAttribute('aria-colspan', '10');
  await expect(grid).toHaveAttribute('aria-activedescendant', originalId!);

  const bounds = (await grid.boundingBox())!;
  await page.mouse.move(bounds.x + 45, bounds.y + 90);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 250, bounds.y + 90, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByLabel('Selection')).toContainText('"focus":{"row":2,"column":2}');
  await page.mouse.click(bounds.x + 250, bounds.y + 90);

  await grid.focus();
  await grid.press('F2');
  const editor = grid.getByRole('textbox', { name: 'Edit cell' });
  await expect(editor).toHaveValue('2:field-1');
  await expect(editor).toBeFocused();
  expect(await scroll.evaluate(element => [element.scrollTop, element.scrollLeft])).toEqual([390, 700]);
  const editorBox = (await editor.boundingBox())!;
  expect(editorBox.x).toBeGreaterThanOrEqual(bounds.x + 100);
  expect(editorBox.x + editorBox.width).toBeLessThanOrEqual(bounds.x + bounds.width - 100);
  expect(editorBox.y).toBeGreaterThanOrEqual(bounds.y + 36);
  expect(editorBox.y + editorBox.height).toBeLessThanOrEqual(bounds.y + bounds.height);
  await editor.fill('edited');
  await editor.press('Enter');
  await expect(page.getByLabel('Committed edit')).toHaveText('2:field-1=edited');

  await grid.press('ArrowRight');
  const focused = async () => grid.evaluate(element => document.getElementById(element.getAttribute('aria-activedescendant') ?? '')?.textContent);
  await expect.poll(focused).toBe('Row 2, field 11');
  await grid.press('ArrowLeft');
  await expect.poll(focused).toBe('Row 2, field 1');
  await grid.press('ArrowDown');
  await expect.poll(focused).toBe('Row 27, field 1');
  expect(await grid.getByRole('gridcell').count()).toBeLessThan(300);
});

test('@m4 keeps a half-million-row merge inside the scaled scroll track', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?merged-window=scaled');
  const grid = page.getByRole('grid', { name: 'Merged window' });
  const scroll = grid.locator('[data-og-scroll]');
  const merge = grid.locator('[role=gridcell][aria-rowspan="499998"]');
  await expect(merge).toHaveCount(1);
  const trackHeightError = () => scroll.evaluate(element => Math.abs(element.scrollHeight - 8_000_036));
  await expect.poll(trackHeightError).toBeLessThanOrEqual(1);
  await scroll.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(grid.getByRole('gridcell', { name: 'Left 499999', exact: true })).toBeInViewport();
  await expect(merge).toHaveAttribute('aria-rowindex', '4');
  await expect.poll(trackHeightError).toBeLessThanOrEqual(1);
  expect(await grid.getByRole('gridcell').count()).toBeLessThan(200);
});

test('@m4 pivots filters, calculates formulas, renders charts, and roundtrips a native workbook', async ({ page }) => {
  await page.goto('/react19-arco266-antd529/dist/?enterprise');
  const pivot = page.getByRole('region', { name: 'Pivot report' });
  const report = pivot.getByRole('grid', { name: 'Pivot result' });
  await expect(report.getByRole('row', { name: /East.*74/ })).toBeVisible();
  await pivot.getByRole('checkbox', { name: /West/ }).check();
  await expect(report.getByRole('row', { name: /East/ })).toHaveCount(0);
  await expect(report.getByRole('row', { name: /West.*46/ })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Account trend' })).toBeVisible();
  const formula = page.getByRole('region', { name: 'Formula' });
  await formula.getByRole('spinbutton', { name: 'First region' }).fill('100');
  await expect(formula.getByLabel('Formula result')).toHaveText('146');

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download workbook' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('accounts.xlsx');
  const path = await download.path();
  const bytes = await readFile(path);
  expect(bytes.subarray(0, 4).toString('hex')).toBe('504b0304');
  await page.getByLabel('Import workbook').setInputFiles({ name: 'accounts.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: bytes });
  await expect(page.getByRole('region', { name: 'Excel' }).getByText('Asia', { exact: true })).toBeVisible();
});

test('@m4 imports the first workbook tab when the ZIP lists another worksheet first', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?enterprise');
  const workbook = fileURLToPath(new URL('./fixtures/workbook-tab-order.xlsx', import.meta.url));
  await page.getByLabel('Import workbook').setInputFiles(workbook);
  await expect(page.getByRole('region', { name: 'Excel' }).getByRole('status')).toHaveText('Opening balance');
});

test('@m4 renders and sorts scalar data with the browser WASM worker', async ({ page }) => {
  await page.goto('/benchmark/?engine=wasm');
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  await expect(grid).toHaveAttribute('aria-rowcount', '500002');
  await grid.locator('[role="columnheader"][data-og-col-id="revenue"] .og-sort').click();
  await expect(grid.locator('[data-og-row-index="0"] [data-og-col-id="revenue"]')).toHaveText('2');
  await expect(page.getByRole('alert')).toHaveCount(0);
});
