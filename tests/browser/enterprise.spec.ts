import { readFile } from 'node:fs/promises';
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

test('@m4 pivots filters, calculates formulas, renders charts, and roundtrips a native workbook', async ({ page }) => {
  await page.goto('/react19-arco266-antd529/dist/?enterprise');
  const pivot = page.getByRole('region', { name: 'Pivot report' });
  const report = pivot.getByRole('grid', { name: 'Pivot result' });
  await expect(report.getByRole('row', { name: /East.*74/ })).toBeVisible();
  await pivot.getByRole('checkbox', { name: /West/ }).check();
  await expect(report.getByRole('row', { name: /East/ })).toHaveCount(0);
  await expect(report.getByRole('row', { name: /West.*46/ })).toBeVisible();
  const server = page.getByRole('region', { name: 'Server-side blocks' });
  await expect(server.getByRole('gridcell', { name: 'Overview 1', exact: true })).toBeVisible();
  await server.getByRole('button', { name: 'Open East group' }).click();
  await expect(server.getByRole('gridcell', { name: 'East 1', exact: true })).toBeVisible();
  await expect(server.getByRole('gridcell', { name: 'Overview 1', exact: true })).toHaveCount(0);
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

test('@m4 renders and sorts scalar data with the browser WASM worker', async ({ page }) => {
  await page.goto('/benchmark/?engine=wasm');
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  await expect(grid).toHaveAttribute('aria-rowcount', '500002');
  await grid.getByRole('button', { name: 'Revenue' }).click();
  await expect(grid.locator('[data-og-row-index="0"] [data-og-col-id="revenue"]')).toHaveText('2');
  await expect(page.getByRole('alert')).toHaveCount(0);
});
