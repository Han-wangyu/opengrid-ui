import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { readWorkbook } from '../../packages/plugin-excel/dist/index.js';

const fixture = '/react17-arco262-ts4/dist/?workbook-export';

test('@m4 keeps workbook cancellation responsive while writing local rows', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?workbook-writer');
  await page.getByRole('button', { name: 'Write local workbook' }).evaluate(button => {
    (button as HTMLButtonElement).click();
    setTimeout(() => document.getElementById('cancel-workbook-writer')?.click(), 0);
  });
  await expect(page.getByLabel('Workbook writer status')).toHaveText('Cancelled');
  const rows = Number(await page.getByLabel('Workbook rows read').textContent());
  expect(rows).toBeGreaterThan(0);
  expect(rows).toBeLessThan(50_000);
});

test('@m4 downloads every row from the opened export revision while the displayed query changes', async ({ page }) => {
  await page.goto(fixture);
  const grid = page.getByRole('grid', { name: 'Versioned export' });
  await expect(grid.getByRole('gridcell', { name: 'Record 1200' })).toBeVisible();
  await expect(grid.locator('[data-og-row-index]')).toHaveCount(3);
  await page.getByRole('button', { name: 'Export Excel', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Exporting Excel…' })).toBeDisabled();
  await expect.poll(() => page.evaluate(() => typeof window.workbookTrace?.resume)).toBe('function');

  await page.getByRole('button', { name: 'Advance revision', exact: true }).click();
  await page.getByRole('tab', { name: 'Closed records', exact: true }).click();
  await expect(grid.getByRole('gridcell', { name: 'Record 1202' })).toBeVisible();
  await expect(grid.locator('[data-og-row-index="0"] [data-og-col-id=revision]')).toHaveText('2');
  await page.getByText('Columns', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Amount', exact: true }).uncheck();
  await expect(grid.locator('[role=columnheader][data-og-col-id="amount"]')).toHaveCount(0);
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() => window.workbookTrace!.resume!()),
  ]);
  const rows = [];
  const bytes = await readFile((await file.path())!);
  for await (const row of readWorkbook(new Blob([new Uint8Array(bytes)]))) rows.push(row.cells);
  expect(rows).toEqual([
    ['Record', 'Amount', 'Revision'],
    ...Array.from({ length: 1_201 }, (_, index) => {
      const amount = 1_200 - index;
      return ['Record ' + amount, amount, 1];
    }),
  ]);
  const trace = await page.evaluate(() => window.workbookTrace);
  expect(trace?.opens).toEqual([{ query: { activeTab: 'open', filters: [], sorting: [{ id: 'amount', desc: true }] }, revision: 1 }]);
  expect(trace?.reads).toEqual([
    { start: 0, end: 512, revision: 1 }, { start: 512, end: 1_024, revision: 1 }, { start: 1_024, end: 1_201, revision: 1 },
  ]);
  expect(trace?.closed).toEqual([1]);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('@m4 cancels a blocked export and rejects a changed revision without downloading a workbook', async ({ page }) => {
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.goto(fixture);
  const button = page.getByRole('button', { name: 'Export Excel', exact: true });
  await expect(page.getByRole('gridcell', { name: 'Record 1200' })).toBeVisible();
  await button.click();
  await expect.poll(() => page.evaluate(() => typeof window.workbookTrace?.resume)).toBe('function');
  await page.getByRole('button', { name: 'Cancel export' }).click();
  await expect(button).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => window.workbookTrace?.aborted)).toBe(1);
  expect(await page.evaluate(() => window.workbookTrace?.reads)).toEqual([{ start: 0, end: 512, revision: 1 }]);

  await page.getByRole('button', { name: 'Return a different revision' }).click();
  await button.click();
  await expect(page.getByRole('alert')).toHaveText('Export failed');
  await expect(button).toBeEnabled();
  expect(await page.evaluate(() => window.workbookTrace?.reads.slice(1))).toEqual([
    { start: 0, end: 512, revision: 1 }, { start: 512, end: 1_024, revision: 1 },
  ]);
  expect(await page.evaluate(() => window.workbookTrace?.closed)).toEqual([1, 1]);
  expect(downloads).toBe(0);
});

for (const phase of ['open', 'read']) {
  test(`@m4 restarts XLSX export when a pending ${phase} ignores cancellation`, async ({ page }) => {
    const downloads: string[] = [];
    page.on('download', file => downloads.push(file.suggestedFilename()));
    await page.goto(`${fixture}&ignore-export-abort=${phase}`);
    const button = page.getByRole('button', { name: 'Export Excel', exact: true });
    await expect(page.getByRole('gridcell', { name: 'Record 1200' })).toBeVisible();
    await button.click();
    await expect.poll(() => page.evaluate(() => typeof window.workbookTrace?.resume)).toBe('function');
    await page.getByRole('button', { name: 'Cancel export' }).click();
    await expect(button).toBeEnabled();
    await expect.poll(() => page.evaluate(() => window.workbookTrace?.closed)).toEqual(phase === 'read' ? [1] : []);

    await page.getByRole('button', { name: 'Advance revision' }).click();
    const downloaded = page.waitForEvent('download');
    await button.click();
    const file = await downloaded;
    const bytes = await readFile((await file.path())!);
    const rows = readWorkbook(new Blob([new Uint8Array(bytes)]));
    await rows.next();
    await expect(rows.next()).resolves.toMatchObject({ value: { cells: ['Record 1200', 1_200, 2] } });
    await rows.return(undefined);
    await expect(button).toBeEnabled();
    await page.evaluate(() => window.workbookTrace!.resume!());

    await expect.poll(() => page.evaluate(() => window.workbookTrace?.closed)).toEqual(phase === 'read' ? [1, 2] : [2, 1]);
    expect(await page.evaluate(() => window.workbookTrace?.aborted)).toBe(1);
    expect(await page.evaluate(() => window.workbookTrace?.reads.filter(read => read.revision === 1)))
      .toEqual(phase === 'read' ? [{ start: 0, end: 512, revision: 1 }] : []);
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(downloads).toEqual(['records.xlsx']);
  });
}
