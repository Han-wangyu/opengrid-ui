import { expect, test } from '@playwright/test';

test('@m5 documentation exposes the 500k sandbox and interactive workflows in both languages', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/docs/');
  await expect(page.getByRole('heading', { name: 'A React grid for real data work.' })).toBeVisible();
  const live = page.frameLocator('iframe[title="500,000 rows in your browser"]');
  const grid = live.getByRole('grid', { name: 'Benchmark grid' });
  await expect(grid).toHaveAttribute('aria-rowcount', '500002');
  await live.getByRole('button', { name: 'Last row' }).click();
  await expect(grid.locator('[data-og-row-index="499999"] [data-og-col-id="sequence"]')).toHaveText('500000');
  await page.getByRole('tab', { name: 'Formulas' }).click();
  await expect(page.getByLabel('Result')).toHaveText('680');
  await page.getByLabel('Q1 amount').fill('100');
  await expect(page.getByLabel('Result')).toHaveText('550');
  await page.getByRole('tab', { name: 'CRUD' }).click();
  await expect(page.getByRole('grid', { name: 'Invoices' }).getByText('Lumen', { exact: true })).toBeVisible();
  await page.getByLabel('Language').selectOption('zh');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.getByRole('heading', { name: '在浏览器里操作 50 万行' })).toBeVisible();
  await expect(page.frameLocator('iframe[title="在浏览器里操作 50 万行"]').getByRole('grid', { name: '压测表格' })).toHaveAttribute('aria-rowcount', '500002');
  await expect(page.getByRole('link', { name: 'Agent Skill' })).toHaveAttribute('href', './agent-skill.md');
  const skill = await page.request.get('/docs/agent-skill.md');
  expect(await skill.text()).toContain('name: opengrid');
  const llms = await page.request.get('/docs/llms.txt');
  expect(await llms.text()).toContain('OpenGrid');
  expect(errors).toEqual([]);
});
