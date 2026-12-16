import { expect, test } from '@playwright/test';

test.describe('M6 CSV wire conformance', () => {
  test('OpenGrid snapshotCSV bytes match AG Grid getDataAsCsv on the same fixture', async ({ page }) => {
    await page.goto('/reference/csv.html');
    await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
    const reference = await page.locator('[data-ref-csv]').textContent();

    await page.goto('/opengrid/#/csv');
    const openGridOutput = page.locator('[data-og-csv]');
    await expect(openGridOutput).not.toHaveText('');
    const openGrid = await openGridOutput.textContent();

    expect(openGrid, `CSV byte mismatch\nreference=${JSON.stringify(reference)}\nopengrid=${JSON.stringify(openGrid)}`)
      .toBe(reference);
  });
});
