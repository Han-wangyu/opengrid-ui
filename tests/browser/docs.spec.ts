import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

test('@m5 documentation exposes the 500k sandbox and interactive workflows in both languages', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/docs/');
  await expect(page.getByRole('heading', { name: 'A React grid for real data work.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Compare both workers' })).toHaveAttribute('href', './benchmark/?engine=compare&lang=en');
  const live = page.frameLocator('iframe[title="500,000 rows in your browser"]');
  const grid = live.getByRole('grid', { name: 'Benchmark grid' });
  await expect(grid).toHaveAttribute('aria-rowcount', '500002');
  await live.getByRole('button', { name: 'Last row' }).click();
  await expect(grid.locator('[data-og-row-index="499999"] [data-og-col-id="sequence"]')).toHaveText('500000');
  await page.getByRole('tab', { name: 'Formulas' }).click();
  await expect(page.getByLabel('Result')).toHaveText('680');
  await page.getByLabel('Q1 amount').fill('100');
  await expect(page.getByLabel('Result')).toHaveText('550');
  await page.getByLabel('Q1 amount').fill('-650');
  await expect(page.getByLabel('Result')).toHaveText('-200');
  await expect(page.getByLabel('Result')).toHaveCSS('background-image', /rgb\(245, 220, 220\)/);
  await page.getByRole('tab', { name: 'CRUD' }).click();
  await expect(page.getByRole('grid', { name: 'Invoices' }).getByText('Lumen', { exact: true })).toBeVisible();
  await page.getByLabel('Language').selectOption('zh');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.getByRole('heading', { name: '在浏览器里操作 50 万行' })).toBeVisible();
  await expect(page.getByRole('link', { name: '同屏对比计算引擎' })).toHaveAttribute('href', './benchmark/?engine=compare&lang=zh');
  await expect(page.frameLocator('iframe[title="在浏览器里操作 50 万行"]').getByRole('grid', { name: '压测表格' })).toHaveAttribute('aria-rowcount', '500002');
  await page.getByRole('tab', { name: '服务端分组' }).click();
  const grouped = page.getByRole('treegrid', { name: '服务端账户' });
  await grouped.getByRole('gridcell', { name: /东区$/ }).locator('..').getByRole('button', { name: '展开分组' }).click();
  await expect(grouped.getByRole('gridcell', { name: /沿海$/ })).toBeVisible();
  await expect(grouped.getByRole('gridcell', { name: /西区$/ })).toBeVisible();
  await page.getByRole('tab', { name: '透视', exact: true }).click();
  const pivot = page.getByRole('complementary', { name: '透视与分组' });
  await pivot.getByRole('tab', { name: '筛选' }).click();
  await expect(pivot.getByRole('combobox', { name: '匹配条件' })).toBeVisible();
  await pivot.getByRole('tab', { name: '结果列' }).click();
  await expect(pivot.getByRole('checkbox', { name: '金额', exact: true })).toBeChecked();
  await expect(page.getByRole('link', { name: 'Agent Skill' })).toHaveAttribute('href', './agent-skill.md');
  const skill = await page.request.get('/docs/agent-skill.md');
  expect(await skill.text()).toContain('name: opengrid');
  const llms = await page.request.get('/docs/llms.txt');
  expect(await llms.text()).toContain('OpenGrid');
  expect(errors).toEqual([]);
});

test('@m5 builds a chart from the current spreadsheet range and committed values', async ({ page }) => {
  await page.goto('/docs/');
  await page.getByRole('tab', { name: 'Charts' }).click();
  const grid = page.getByRole('grid', { name: 'Monthly sales' });
  const first = grid.getByRole('gridcell', { name: '2026-01' });
  const february = grid.locator('[data-og-row-index="1"] [data-og-col-id="sales"]');
  await february.dblclick();
  const editor = grid.getByRole('textbox', { name: 'Edit cell' });
  await editor.fill('245');
  await editor.press('Enter');
  await expect(february).toHaveText('245');

  await first.click();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Copy' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Chart selection' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(grid).toBeFocused();
  const chart = page.getByRole('region', { name: 'Selected data' });
  await expect(chart.getByRole('img', { name: 'Sales' })).toBeVisible();
  await expect(chart.getByRole('img', { name: 'Costs' })).toHaveCount(0);
  await expect(chart.locator('dt')).toHaveText(['2026-01', '2026-02']);
  await expect(chart.locator('dd')).toHaveText(['140', '245']);
});

test('@m4 imports shared strings from an independently generated XLSX in the browser', async ({ page }) => {
  await page.goto('/docs/?lang=en');
  await page.getByRole('tab', { name: 'Excel', exact: true }).click();
  // XlsxWriter 3.3.5 generated the fixture with write_string and write_rich_string.
  const path = fileURLToPath(new URL('./fixtures/spreadsheet-text.xlsx', import.meta.url));
  await page.getByLabel('Import CSV or XLSX').setInputFiles(path);
  const grid = page.getByRole('grid', { name: 'Workbook' });
  await expect(grid.getByRole('columnheader')).toHaveText(['Line endings', 'Literal token', 'Rich text']);
  const cells = grid.getByRole('gridcell');
  await expect(cells).toHaveCount(3);
  expect(await cells.allTextContents()).toEqual(['First\r\nSecond\t终🙂', 'literal _x000D_ and _x005F_', '账单𠮷']);
});

test('@m5 releases superseded file imports and previews only the current file', async ({ page }) => {
  await page.addInitScript(() => {
    const open = File.prototype.stream;
    File.prototype.stream = function () {
      if (this.name !== 'waiting.csv') return open.call(this);
      return new ReadableStream<Uint8Array>({
        pull() { document.documentElement.dataset.inputWaiting = 'true'; },
        cancel() {
          const root = document.documentElement;
          root.dataset.inputWaiting = 'false';
          root.dataset.inputsClosed = String(Number(root.dataset.inputsClosed ?? 0) + 1);
        },
      });
    };
  });
  await page.goto('/docs/?lang=en');
  await page.getByRole('tab', { name: 'Excel', exact: true }).click();
  const file = page.getByLabel('Import CSV or XLSX');
  const html = page.locator('html');
  const stalled = { name: 'waiting.csv', mimeType: 'text/csv', buffer: Buffer.from('old\nOld preview') };
  await file.setInputFiles(stalled);
  await expect(html).toHaveAttribute('data-input-waiting', 'true');
  await file.setInputFiles({ name: 'latest.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,Total\r\nLumen,42') });
  const grid = page.getByRole('grid', { name: 'Workbook' });
  await expect(grid.getByRole('gridcell', { name: 'Lumen' })).toBeVisible();
  await expect(html).toHaveAttribute('data-inputs-closed', '1');

  await file.setInputFiles(stalled);
  await expect(html).toHaveAttribute('data-input-waiting', 'true');
  await page.getByRole('button', { name: 'Cancel import' }).click();
  await expect(html).toHaveAttribute('data-inputs-closed', '2');
  await expect(grid.getByRole('gridcell', { name: 'Lumen' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await file.setInputFiles(stalled);
  await expect(html).toHaveAttribute('data-input-waiting', 'true');
  await page.getByRole('tab', { name: 'CRUD' }).click();
  await expect(html).toHaveAttribute('data-inputs-closed', '3');
});
