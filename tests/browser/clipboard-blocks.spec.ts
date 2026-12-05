import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { ViewportQuery } from '../../packages/core/src/engine/protocol';

interface ClipboardSample { rows: number; first: string; last: string; inOrder: boolean }

declare global {
  interface Window {
    copiedWindows: Array<ViewportQuery['rowRange']>;
    clipboardStarts: number;
    clipboardSamples: ClipboardSample[];
    clipboardFailures: number;
    clipboardReadsInFlight: number;
    releaseClipboardRead?: () => void;
  }
}

async function observeCopy(page: Page, shortSecondBlock = false) {
  await page.addInitScript(shortSecondBlock => {
    window.copiedWindows = [];
    window.clipboardStarts = 0;
    window.clipboardSamples = [];
    window.clipboardFailures = 0;
    window.clipboardReadsInFlight = 0;
    const capture = (text: string) => {
      const lines = text.split('\r\n');
      window.clipboardSamples.push({ rows: lines.length, first: lines[0]!, last: lines.at(-1)!,
        inOrder: lines.every((line, index) => line === String(Number(lines[0]) + index)) });
    };
    Object.defineProperty(navigator, 'clipboard', { value: {
      async write(items: ClipboardItem[]) {
        window.clipboardStarts++;
        try { capture(await (await items[0]!.getType('text/plain')).text()); }
        catch (error) { window.clipboardFailures++; throw error; }
      },
      async writeText(text: string) { window.clipboardStarts++; capture(text); },
    } });

    const pending = new Set<string>();
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', event => {
          if (!event.isTrusted || !pending.delete(event.data.requestId)) return;
          if (window.copiedWindows.length === 1) {
            event.stopImmediatePropagation();
            window.releaseClipboardRead = () => {
              window.clipboardReadsInFlight--;
              this.dispatchEvent(new MessageEvent('message', { data: event.data }));
            };
          } else window.clipboardReadsInFlight--;
        });
      }

      postMessage(message: { requestId: string; payload: { kind: string; query?: ViewportQuery } }, transfer?: Transferable[]) {
        const { kind, query } = message.payload;
        if (kind === 'window' && query?.columnIds.length === 1 && query.columnIds[0] === 'sequence') {
          pending.add(message.requestId);
          window.copiedWindows.push(query.rowRange);
          window.clipboardReadsInFlight++;
          if (shortSecondBlock && window.copiedWindows.length === 2) {
            const [from, to] = query.rowRange;
            message = { ...message, payload: { kind, query: { ...query, rowRange: [from, to - 1] } } };
          }
        }
        super.postMessage(message, transfer ?? []);
      }
    };
  }, shortSecondBlock);
}

for (const engine of ['js', 'wasm']) {
  test(`@m3 copies 500,000 cells in bounded ${engine} Worker windows`, async ({ page }) => {
    await observeCopy(page);
    await page.goto(`/benchmark/?sheet&engine=${engine}`);
    const grid = page.getByRole('grid', { name: 'Benchmark grid' });
    await expect(grid.locator('[data-og-row-index="0"]')).toBeVisible();
    await grid.focus();
    const active = await grid.getAttribute('aria-activedescendant');
    expect(active).toBeTruthy();
    await page.keyboard.press('Control+Space');
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Copy' }).click();
    await expect.poll(() => page.evaluate(() => typeof window.releaseClipboardRead)).toBe('function');
    const pending = await page.evaluate(() => ({ windows: window.copiedWindows, starts: window.clipboardStarts,
      inFlight: window.clipboardReadsInFlight, copied: window.clipboardSamples.length }));
    expect(pending.windows).toEqual([[0, 4096]]);
    expect(pending).toMatchObject({ starts: 1, inFlight: 1, copied: 0 });
    await page.evaluate(() => window.releaseClipboardRead!());
    await expect.poll(() => page.evaluate(() => window.clipboardSamples), { timeout: 20_000 }).toEqual([
      { rows: 500_000, first: '1', last: '500000', inOrder: true },
    ]);
    const windows = await page.evaluate(() => window.copiedWindows);
    expect(windows.at(-1)?.[1]).toBe(500_000);
    for (const [index, [start, end]] of windows.entries()) {
      expect(start).toBe(index === 0 ? 0 : windows[index - 1]![1]);
      expect(end - start).toBeLessThanOrEqual(4096);
    }
    await expect(grid).toHaveAttribute('aria-activedescendant', active!);
    await expect(grid).toBeFocused();
  });
}

test('@m3 a newer copy supersedes a pending Worker copy', async ({ page }) => {
  await observeCopy(page);
  await page.goto('/benchmark/?sheet&engine=js');
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  await expect(grid.locator('[data-og-row-index="0"]')).toBeVisible();
  await grid.focus();
  await page.keyboard.press('Control+Space');
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await expect.poll(() => page.evaluate(() => typeof window.releaseClipboardRead)).toBe('function');

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await expect.poll(() => page.evaluate(() => window.clipboardStarts)).toBe(2);
  await page.evaluate(() => window.releaseClipboardRead!());
  await expect.poll(() => page.evaluate(() => window.clipboardSamples)).toEqual([
    { rows: 1, first: '2', last: '2', inOrder: true },
  ]);
  await expect.poll(() => page.evaluate(() => window.clipboardFailures)).toBe(1);
  expect(await page.evaluate(() => window.copiedWindows)).toEqual([[0, 4096], [1, 2]]);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('@m3 a short clipboard block rejects the write before returning any data', async ({ page }) => {
  await observeCopy(page, true);
  await page.goto('/benchmark/?sheet&engine=js');
  const grid = page.getByRole('grid', { name: 'Benchmark grid' });
  await expect(grid.locator('[data-og-row-index="0"]')).toBeVisible();
  await grid.focus();
  await page.keyboard.press('Control+Space');
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await expect.poll(() => page.evaluate(() => typeof window.releaseClipboardRead)).toBe('function');
  await page.evaluate(() => window.releaseClipboardRead!());
  await expect(page.getByRole('alert')).toContainText('Clipboard source returned 4095 rows for [4096, 8192)');
  const result = await page.evaluate(() => ({ samples: window.clipboardSamples, windows: window.copiedWindows }));
  expect(result).toEqual({ samples: [], windows: [[0, 4096], [4096, 8192]] });
});

test('@m3 a new copy cancels an abandoned row-source window', async ({ page }) => {
  await observeCopy(page);
  await page.goto('/react17-arco262-ts4/dist/?selection-source=copy');
  const grid = page.getByRole('grid', { name: 'Source selection' });
  await expect(grid.getByRole('gridcell', { name: '1', exact: true })).toBeVisible();
  await grid.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await expect.poll(() => page.evaluate(() => typeof window.selectionSourceTrace.release)).toBe('function');
  await grid.getByRole('gridcell', { name: '2', exact: true }).click();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await expect.poll(() => page.evaluate(() => window.clipboardSamples)).toEqual([
    { rows: 1, first: '2', last: '2', inOrder: true },
  ]);
  expect(await page.evaluate(() => window.selectionSourceTrace.aborts)).toBe(1);
  await page.evaluate(() => window.selectionSourceTrace.release!());
  await expect.poll(() => page.evaluate(() => window.clipboardFailures)).toBe(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
