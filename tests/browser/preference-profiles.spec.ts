import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const host = '/react17-arco262-ts4/dist/?preference-profiles';
const reads = (page: Page) => page.evaluate(() => window.preferenceProbe?.reads.map(read => read.scope));
const writes = (page: Page) => page.evaluate(() => window.preferenceProbe?.writes.map(({ scope, value }) => ({ scope, value })));
const accept = (page: Page, kind: 'reads' | 'writes', index: number) => page.evaluate(([type, offset]) => {
  window.preferenceProbe![type][offset]!.accept();
}, [kind, index] as const);
const button = (page: Page, name: string) => page.getByRole('button', { name });

test('@m2 starts a new preference profile from its own defaults and restores untouched fields', async ({ page }) => {
  await page.goto(host);
  await expect.poll(() => reads(page)).toEqual(['primary:a']);
  await expect(page.getByRole('gridcell', { name: 'Lumen' })).toBeVisible();
  const density = page.getByLabel('Density');
  const amount = page.getByRole('columnheader', { name: 'Amount' });
  await accept(page, 'reads', 0);
  await expect(density).toHaveValue('compact');
  await expect(amount).toHaveCount(0);
  await density.selectOption('comfortable');
  await expect.poll(() => writes(page)).toContainEqual(expect.objectContaining({
    scope: 'primary:a', value: expect.objectContaining({ density: 'comfortable' }),
  }));
  await button(page, 'Profile B').click();
  await expect.poll(() => reads(page)).toEqual(['primary:a', 'primary:b']);
  await expect(density).toHaveValue('normal');
  await expect(amount).toBeVisible();
  await page.getByText('Columns', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Amount' }).uncheck();
  await accept(page, 'reads', 1);
  await expect(density).toHaveValue('compact');
  await expect(amount).toHaveCount(0);
  await expect.poll(() => writes(page)).toContainEqual(expect.objectContaining({
    scope: 'primary:b', value: expect.objectContaining({ density: 'compact', columnVisibility: { amount: false } }),
  }));
});

test('@m2 discards stale preference reads and waits for a replacement storage adapter', async ({ page }) => {
  await page.clock.install();
  await page.goto(host);
  await expect.poll(() => reads(page)).toEqual(['primary:a']);
  const density = page.getByLabel('Density');
  await accept(page, 'reads', 0);
  await expect(density).toHaveValue('compact');
  await button(page, 'Secondary storage').click();
  await expect.poll(() => reads(page)).toEqual(['primary:a', 'secondary:a']);
  await page.clock.runFor(200);
  expect(await writes(page)).toEqual([]);
  await expect(density).toHaveValue('normal');
  await button(page, 'Primary storage').click();
  await expect.poll(() => reads(page)).toEqual(['primary:a', 'secondary:a', 'primary:a']);
  await accept(page, 'reads', 2);
  await expect(density).toHaveValue('compact');
  await accept(page, 'reads', 1);
  await page.clock.runFor(200);
  await expect(density).toHaveValue('compact');
  expect(await writes(page)).toEqual([]);
});

test('@m2 saves edits on profile change and waits for prior writes only on the matching profile', async ({ page }) => {
  await page.clock.install();
  await page.goto(host);
  await expect.poll(() => reads(page)).toEqual(['primary:a']);
  await accept(page, 'reads', 0);
  const density = page.getByLabel('Density');
  await expect(density).toHaveValue('compact');
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));

  await density.selectOption('comfortable');
  await button(page, 'Profile B').dispatchEvent('click');
  await expect.poll(() => reads(page)).toEqual(['primary:a', 'primary:b']);
  await expect.poll(() => writes(page)).toEqual([expect.objectContaining({
    scope: 'primary:a', value: expect.objectContaining({ density: 'comfortable' }),
  })]);
  await accept(page, 'reads', 1);
  await expect(density).toHaveValue('compact');
  await density.selectOption('normal');
  await page.clock.runFor(200);
  await expect.poll(async () => (await writes(page))?.map(write => write.scope)).toEqual(['primary:a', 'primary:b']);

  await button(page, 'Profile A').dispatchEvent('click');
  await expect(density).toHaveValue('normal');
  await page.clock.runFor(200);
  expect(await reads(page)).toEqual(['primary:a', 'primary:b']);
  await accept(page, 'writes', 0);
  await expect.poll(() => reads(page)).toEqual(['primary:a', 'primary:b', 'primary:a']);
  await accept(page, 'reads', 2);
  await expect(density).toHaveValue('comfortable');
  await accept(page, 'writes', 1);
});

test('@m2 keeps in-memory controls usable after a failed preference read without overwriting the saved profile', async ({ page }) => {
  await page.clock.install();
  await page.goto(host);
  await expect.poll(() => reads(page)).toEqual(['primary:a']);
  await page.evaluate(() => window.preferenceProbe!.reads[0]!.fail());
  await expect(page.getByLabel('Preference errors')).toHaveText('1');
  const density = page.getByLabel('Density');
  await density.selectOption('comfortable');
  await expect(density).toHaveValue('comfortable');
  await page.clock.runFor(200);
  expect(await writes(page)).toEqual([]);

  await button(page, 'Profile B').click();
  await expect.poll(() => reads(page)).toEqual(['primary:a', 'primary:b']);
  await button(page, 'Profile A').click();
  await expect.poll(() => reads(page)).toEqual(['primary:a', 'primary:b', 'primary:a']);
  await accept(page, 'reads', 2);
  await expect(density).toHaveValue('compact');
  expect(await writes(page)).toEqual([]);
});

test('@m2 waits for a replaced grid instance to finish saving the same preference profile', async ({ page }) => {
  await page.clock.install();
  await page.goto(host);
  await expect.poll(() => reads(page)).toEqual(['primary:a']);
  await accept(page, 'reads', 0);
  const density = page.getByLabel('Density');
  await expect(density).toHaveValue('compact');
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
  await density.selectOption('comfortable');

  await button(page, 'Remount grid').dispatchEvent('click');
  await expect(density).toHaveValue('normal');
  await page.clock.runFor(200);
  expect(await reads(page)).toEqual(['primary:a']);
  await expect.poll(() => writes(page)).toEqual([expect.objectContaining({
    scope: 'primary:a', value: expect.objectContaining({ density: 'comfortable' }),
  })]);
  await accept(page, 'writes', 0);
  await expect.poll(() => reads(page)).toEqual(['primary:a', 'primary:a']);
  await accept(page, 'reads', 1);
  await expect(density).toHaveValue('comfortable');
});
