import { expect, test } from '@playwright/test';

const fixture = '/react17-arco262-ts4/dist/?host-page';

test('@m2 renders already paged host rows and keeps host loading, retry and export metadata', async ({ page }) => {
  await page.goto(fixture);
  const grid = page.getByRole('grid', { name: 'Managed pages' });
  await expect(grid.getByRole('gridcell', { name: 'Host record 21', exact: true })).toBeVisible();
  const pager = page.getByRole('navigation', { name: 'Page' });
  await expect(pager).toContainText('65 rows');
  await expect(pager).toContainText('Page 3 of 7');
  await expect(page.getByLabel('Provider calls')).toHaveText('0');

  await pager.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByLabel('Requested page')).toHaveText('4');
  await expect(grid.locator('..')).toHaveAttribute('aria-busy', 'true');
  await expect(grid.getByRole('gridcell', { name: 'Host record 21', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Export Excel' }).click();
  await expect(page.getByLabel('Exported page')).toHaveText('3: Host record 21');

  await page.getByRole('button', { name: 'Fail host response' }).click();
  await page.getByRole('alert').getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByLabel('Host reloads')).toHaveText('1');
  await expect(grid.locator('..')).toHaveAttribute('aria-busy', 'true');
  await page.getByRole('button', { name: 'Apply host response' }).click();
  await expect(grid.getByRole('gridcell', { name: 'Host record 31', exact: true })).toBeVisible();
  await expect(grid.locator('..')).toHaveAttribute('aria-busy', 'false');

  await page.getByRole('button', { name: 'Use host pager' }).click();
  await expect(pager).toHaveCount(0);
  await page.getByRole('button', { name: 'Empty host response' }).click();
  await expect(page.getByText('No rows match')).toBeVisible();
  await expect(page.getByLabel('Provider calls')).toHaveText('0');
});

test('@m2 aborts an old request on entering host page mode and restores request mode', async ({ page }) => {
  await page.goto(fixture + '=switch');
  const grid = page.getByRole('grid', { name: 'Managed pages' });
  await expect(page.getByLabel('Provider calls')).toHaveText('1');
  await page.getByRole('button', { name: 'Switch provider' }).click();
  await expect(page.getByLabel('Provider aborts')).toHaveText('1');
  await page.getByRole('button', { name: 'Resolve provider' }).click();
  await expect(grid.getByRole('gridcell', { name: 'Host record 21', exact: true })).toBeVisible();
  await expect(grid.getByRole('gridcell', { name: 'Remote record' })).toHaveCount(0);
  await expect(page.getByLabel('Provider calls')).toHaveText('1');

  await page.getByRole('button', { name: 'Switch provider' }).click();
  await expect(page.getByLabel('Provider calls')).toHaveText('2');
  await page.getByRole('button', { name: 'Resolve provider' }).click();
  await expect(grid.getByRole('gridcell', { name: 'Remote record' })).toBeVisible();
});
