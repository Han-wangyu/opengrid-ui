import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

const fixture = '/react17-arco262-ts4/dist/?chart-cells';
const white = [255, 255, 255];
const green = [35, 110, 89];
const red = [164, 49, 67];

async function paintedColors(locator: Locator, points: readonly (readonly [number, number])[]) {
  const screenshot = await locator.screenshot({ scale: 'css' });
  return locator.page().evaluate(async ({ png, points }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return points.map(([x, y]) => Array.from(context.getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1).data).slice(0, 3));
  }, { png: screenshot.toString('base64'), points });
}

test('@m4 paints signed data bars on either side of zero in a packed host', async ({ page }) => {
  await page.goto(fixture);
  const grid = page.getByRole('grid', { name: 'Account charts' });
  const sample = (name: string) => paintedColors(
    grid.getByRole('row', { name: new RegExp(`^${name}`) }).locator('[data-og-col-id="change"] > div'),
    [[.1, .08], [.3, .08], [.55, .08], [.85, .08]],
  );
  expect(await sample('Loss')).toEqual([white, red, white, white]);
  expect(await sample('Gain')).toEqual([white, white, green, white]);
  expect(await sample('Flat')).toEqual([white, white, white, white]);
  expect(await sample('Missing')).toEqual([white, white, white, white]);
});

test('@m4 paints isolated sparkline points and leaves real gaps in a packed host', async ({ page }) => {
  await page.goto(fixture);
  const row = page.getByRole('row', { name: /^Loss/ });
  const line = row.getByRole('img', { name: 'Line history' });
  const linePixels = await paintedColors(line, [[2 / 104, 2 / 28], [26 / 104, 14 / 28], [52 / 104, 26 / 28], [102 / 104, 14 / 28]]);
  expect(linePixels[0]).not.toEqual(white);
  expect(linePixels[1]).toEqual(white);
  expect(linePixels[2]).not.toEqual(white);
  expect(linePixels[3]).not.toEqual(white);

  const area = row.getByRole('img', { name: 'Area history' });
  const areaPixels = await paintedColors(area, [[2 / 104, 2 / 28], [26 / 104, 14 / 28]]);
  expect(areaPixels[0]).not.toEqual(white);
  expect(areaPixels[1]).toEqual(white);

  const bars = row.getByRole('img', { name: 'Bar history' }).locator('rect');
  expect(await bars.evaluateAll(rects => rects.map(rect => rect.getAttribute('height')))).toEqual(['12', '12', '0']);
});

async function openChartFixture(page: Page, mode: string) {
  await page.addInitScript(() => {
    window.chartSelectionReads = [];
    window.chartSelectionReadReleased = false;
    window.chartSelectionAborts = 0;
    window.chartActionsFinished = 0;
  });
  await page.goto(`/react17-arco262-ts4/dist/?chart-selection=${mode}`);
  const grid = page.getByRole('grid', { name: 'Selectable accounts' });
  await expect(grid.getByText('Account 1-1', { exact: true })).toBeVisible();
  await grid.focus();
  return page.getByRole('status', { name: 'Chart result' });
}

async function chartSelection(page: Page) {
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Chart selection' }).click();
}

function chartWindows(page: Page) {
  return page.evaluate(() => window.chartSelectionReads.filter(([start, end]) => end - start > 1_000 || start >= 4096));
}

async function releaseChartRead(page: Page) {
  await page.evaluate(async () => {
    window.releaseChartSelectionRead!();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  expect(await page.evaluate(() => window.chartSelectionReadReleased)).toBe(true);
}

test('@m4 charts a 500,000-row selection through bounded reads', async ({ page }) => {
  const chart = await openChartFixture(page, 'large');
  await page.keyboard.press('Control+a');
  await chartSelection(page);
  await expect(chart).toHaveText(JSON.stringify({
    count: 500_000, first: 'Account 1-1', last: 'Account 1-500000', firstAmount: 1, lastAmount: 500_000, sequential: true,
  }));
  const reads = await chartWindows(page);
  expect(reads).toHaveLength(123);
  expect(reads[0]).toEqual([0, 4096]);
  expect(reads.at(-1)?.[1]).toBe(500_000);
  for (const [index, [start, end]] of reads.entries()) {
    expect(start).toBe(index === 0 ? 0 : reads[index - 1]![1]);
    expect(end - start).toBeLessThanOrEqual(4096);
  }
});

test('@m4 a short chart read leaves the previous chart unchanged', async ({ page }) => {
  const chart = await openChartFixture(page, 'short');
  await page.keyboard.press('Shift+Space');
  await chartSelection(page);
  const previous = JSON.stringify({
    count: 1, first: 'Account 1-1', last: 'Account 1-1', firstAmount: 1, lastAmount: 1, sequential: true,
  });
  await expect(chart).toHaveText(previous);
  await page.keyboard.press('Control+a');
  await chartSelection(page);
  await expect(page.getByRole('alert')).toContainText('Selection source returned 4095 rows for [4096, 8192)');
  await expect(chart).toHaveText(previous);
  expect(await chartWindows(page)).toEqual([[0, 4096], [4096, 8192]]);
});

test('@m4 a new chart action supersedes a held selection read', async ({ page }) => {
  const chart = await openChartFixture(page, 'held');
  await page.keyboard.press('Control+a');
  await chartSelection(page);
  await expect.poll(() => page.evaluate(() => typeof window.releaseChartSelectionRead)).toBe('function');

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+Space');
  await chartSelection(page);
  const latest = JSON.stringify({
    count: 1, first: 'Account 1-2', last: 'Account 1-2', firstAmount: 2, lastAmount: 2, sequential: true,
  });
  await expect(chart).toHaveText(latest);
  await expect.poll(() => page.evaluate(() => window.chartActionsFinished)).toBe(2);
  expect(await page.evaluate(() => window.chartSelectionAborts)).toBe(1);
  await releaseChartRead(page);
  await expect(chart).toHaveText(latest);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await chartWindows(page)).toEqual([[0, 4096]]);
});

test('@m4 replacing the grid source drops a held chart result', async ({ page }) => {
  const chart = await openChartFixture(page, 'held');
  await page.keyboard.press('Control+a');
  await chartSelection(page);
  await expect.poll(() => page.evaluate(() => typeof window.releaseChartSelectionRead)).toBe('function');

  await page.getByRole('button', { name: 'Replace chart source' }).click();
  await expect(page.getByText('Account 2-1', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.chartActionsFinished)).toBe(1);
  expect(await page.evaluate(() => window.chartSelectionAborts)).toBe(1);
  expect(await page.evaluate(() => window.chartSelectionReadReleased)).toBe(false);
  await releaseChartRead(page);
  await expect(chart).toBeEmpty();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await chartWindows(page)).toEqual([[0, 4096]]);
});
