import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';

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
