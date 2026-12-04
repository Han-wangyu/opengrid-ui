import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';

const fixture = '/react17-arco262-ts4/dist/?row-selection=';
const rowBox = (grid: Locator, name: string) => grid.getByRole('gridcell', { name, exact: true }).locator('..').getByRole('checkbox', { name: 'Select row' });

test('@m2 reports partial page selection and keeps controlled keys across pages', async ({ page }) => {
  await page.goto(fixture + 'controlled');
  const grid = page.getByRole('grid', { name: 'Selection grid' });
  const header = grid.getByRole('checkbox', { name: 'Select page' });
  const selection = page.getByTestId('selection');
  await expect(rowBox(grid, 'Ada')).toBeChecked();
  await expect(header).toBeChecked({ indeterminate: true });
  await header.press('Space');
  await expect(page.getByLabel('Selection proposal')).toHaveText('ada,grace');
  await expect(header).toBeChecked({ indeterminate: true });
  await expect(rowBox(grid, 'Grace')).not.toBeChecked();

  const accept = page.getByRole('button', { name: 'Accept selection' });
  await accept.click();
  await expect(header).toBeChecked();
  await expect(rowBox(grid, 'Summary')).not.toBeChecked();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(rowBox(grid, 'Katherine')).toBeEnabled();
  await expect(header).not.toBeChecked();
  await header.click();
  await accept.click();
  await expect(selection).toHaveText('ada,grace,katherine,margaret');

  await page.getByRole('button', { name: 'Previous page' }).click();
  await expect(rowBox(grid, 'Grace')).toBeEnabled();
  await header.click();
  await accept.click();
  await expect(selection).toHaveText('katherine,margaret');
  await page.getByRole('button', { name: 'Clear batch' }).click();
  await expect(selection).toHaveText('katherine,margaret');
  await accept.click();
  await expect(selection).toHaveCount(0);
});

test('@m2 uses host page metadata to distinguish retained results from the requested page', async ({ page }) => {
  await page.goto('/react17-arco262-ts4/dist/?host-page');
  const grid = page.getByRole('grid', { name: 'Managed pages' });
  const header = grid.getByRole('checkbox', { name: 'Select page' });
  await rowBox(grid, 'Host record 21').check();
  await expect(header).toBeChecked({ indeterminate: true });
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(rowBox(grid, 'Host record 21')).toBeDisabled();
  await page.getByRole('button', { name: 'Fail host response' }).click();
  await expect(header).toBeDisabled();
  await page.getByRole('button', { name: 'Apply host response' }).click();
  await expect(rowBox(grid, 'Host record 31')).toBeEnabled();
  await expect(header).not.toBeChecked();
  await header.click();
  await expect(page.getByText('11 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Empty host response' }).click();
  await expect(header).toBeDisabled();
  await expect(page.getByText('11 selected')).toBeVisible();
});

test('@m2 protects retained rows during an asynchronous page change and failure', async ({ page }) => {
  await page.goto(fixture + 'request');
  const grid = page.getByRole('grid', { name: 'Selection grid' });
  const header = grid.getByRole('checkbox', { name: 'Select page' });
  const receive = page.getByRole('button', { name: 'Receive page' });
  await expect(header).toBeDisabled();
  await receive.click();
  await rowBox(grid, 'Ada').check();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(header).toBeEnabled();
  await receive.click();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(rowBox(grid, 'Ada')).toBeDisabled();
  await expect(header).toBeDisabled();
  await page.getByRole('button', { name: 'Fail page' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(header).toBeDisabled();
  await expect(page.getByTestId('selection')).toHaveText('ada');

  await page.getByRole('button', { name: 'Retry' }).click();
  await receive.click();
  await expect(rowBox(grid, 'Katherine')).toBeEnabled();
  await header.click();
  await expect(page.getByTestId('selection')).toHaveText('ada,katherine,margaret');
});

test('@m2 selects loaded viewport keys without overscan, summaries or projection leakage', async ({ page }) => {
  await page.goto(fixture + 'source');
  const grid = page.getByRole('grid', { name: 'Selection grid' });
  const header = grid.getByRole('checkbox', { name: 'Select visible rows' });
  await expect(rowBox(grid, 'Record 0')).toBeEnabled();
  await expect(header).toBeEnabled();
  await expect(page.getByLabel('Requested columns')).toHaveText('title');
  await rowBox(grid, 'Record 0').check();
  const selection = page.getByTestId('selection');
  await expect(selection).toHaveText('key-0');
  await expect(header).toBeChecked({ indeterminate: true });
  await expect(grid.getByRole('gridcell', { name: 'Record 4', exact: true })).toBeAttached();
  await header.click();
  await expect(selection).toHaveText('key-0,key-1,key-2,key-3');
  await expect(rowBox(grid, 'Summary')).not.toBeChecked();

  await grid.locator('[data-og-scroll]').evaluate(element => { element.scrollTop = 400 * 30; });
  await expect(header).toBeDisabled();
  await page.getByRole('button', { name: 'Receive window' }).click();
  await expect(rowBox(grid, 'Record 400')).toBeEnabled();
  await expect(header).not.toBeChecked();
  await header.click();
  await expect(selection).toHaveText('key-0,key-1,key-2,key-3,key-400,key-401,key-402,key-403');
  await header.click();
  await expect(selection).toHaveText('key-0,key-1,key-2,key-3');
});
