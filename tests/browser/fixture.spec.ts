import { expect, test } from '@playwright/test';

for (const host of ['react17-arco262-ts4', 'react18-arco-antd', 'react19-arco266-antd529']) {
  test(`@m0 ${host} renders both grids and opens native feedback`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`/${host}/dist/`);
    await expect(page.getByRole('grid', { name: 'Arco grid' }).getByRole('gridcell')).toHaveText('Ada Lovelace');
    await expect(page.getByRole('grid', { name: 'Ant Design grid' }).getByRole('gridcell')).toHaveText('Ada Lovelace');
    for (const [name, design] of [['Arco', 'Arco Design'], ['Ant', 'Ant Design']] as const) {
      await page.getByRole('button', { name: name + ' tooltip', exact: true }).hover();
      await expect(page.getByText(design + ' tooltip', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: name + ' message', exact: true }).click();
      await expect(page.getByText(design + ' message', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: name + ' modal', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText(design + ' modal');
      await dialog.getByRole('button', { name: /^(ok|confirm|确定)$/i }).click();
      await expect(dialog).not.toBeVisible();
    }
    expect(errors).toEqual([]);
  });
}
