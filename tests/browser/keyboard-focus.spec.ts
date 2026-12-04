import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

function focusTarget(grid: Locator) {
  return grid.evaluate(element => {
    const id = element.getAttribute('aria-activedescendant');
    const cell = id ? element.ownerDocument.getElementById(id) : null;
    return cell && element.contains(cell) ? cell.textContent : null;
  });
}

async function enterSheet(page: Page, delayed = false) {
  await page.goto(`/react17-arco262-ts4/dist/?keyboard-focus=${delayed ? 'delayed' : 'local'}`);
  const before = page.getByRole('button', { name: delayed ? 'Load rows' : 'Before sheet' });
  await before.focus();
  await page.keyboard.press('Tab');
  const grid = page.getByRole('grid', { name: 'Keyboard focus' });
  await expect(grid).toBeFocused();
  return grid;
}

test('@m3 exposes the first cell on keyboard entry and separates focus from selection', async ({ page }) => {
  const grid = await enterSheet(page);
  const recorded = page.getByLabel('Recorded selection');
  await expect.poll(() => focusTarget(grid)).toBe('Row 0, field 0');
  const first = grid.getByRole('gridcell', { name: 'Row 0, field 0', exact: true });
  await expect(first).toHaveCSS('outline-style', 'solid');
  await expect(first).toHaveAttribute('aria-selected', 'false');
  await expect(recorded).toHaveText('[]');
  await page.keyboard.press('F2');
  const editor = grid.getByRole('textbox', { name: 'Edit cell' });
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue('0:field-0');
  await editor.press('Escape');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => focusTarget(grid)).toBe('Row 0, field 1');
  await expect(recorded).toHaveText('[{"anchor":{"row":0,"column":1},"focus":{"row":0,"column":1}}]');
  await page.keyboard.press('Escape');
  await expect(recorded).toHaveText('[]');
  await expect.poll(() => focusTarget(grid)).toBe('Row 0, field 1');
});

test('@m3 restores the active cell after both axes virtualize it away and respects pointer focus', async ({ page }) => {
  const grid = await enterSheet(page);
  const scroll = grid.locator('[data-og-scroll]');
  const after = page.getByRole('button', { name: 'After sheet' });
  const final = grid.getByRole('gridcell', { name: 'Row 79, field 19' });
  await page.keyboard.press('Control+End');
  await expect.poll(() => focusTarget(grid)).toBe('Row 79, field 19');
  await after.focus();
  await scroll.evaluate(element => element.scrollTo({ top: 0, left: 0 }));
  await expect(final).toHaveCount(0);
  await expect(grid).not.toHaveAttribute('aria-activedescendant', /.+/);
  await grid.focus();
  await expect(grid).toBeFocused();
  await expect.poll(() => focusTarget(grid)).toBe('Row 79, field 19');
  await expect(final).toBeInViewport({ ratio: .99 });

  await page.keyboard.press('Tab');
  await expect(grid).not.toBeFocused();
  await expect(scroll).not.toBeFocused();
  await after.focus();
  await scroll.evaluate(element => element.scrollTo({ top: 0, left: 0 }));
  const first = grid.getByRole('gridcell', { name: 'Row 0, field 0', exact: true });
  await first.click();
  await expect.poll(() => focusTarget(grid)).toBe('Row 0, field 0');
  expect(await scroll.evaluate(element => [element.scrollTop, element.scrollLeft])).toEqual([0, 0]);
});

test('@m3 exposes an active descendant when the first visible asynchronous rows arrive', async ({ page }) => {
  const grid = await enterSheet(page, true);
  const scroll = grid.locator('[data-og-scroll]');
  await expect(grid.getByRole('gridcell')).toHaveCount(0);
  await expect(grid).not.toHaveAttribute('aria-activedescendant', /.+/);
  await scroll.evaluate(element => element.scrollTo({ top: 360, left: 500 }));
  await page.getByRole('button', { name: 'Load rows' }).evaluate(button => button.click());
  await expect.poll(() => focusTarget(grid)).toBe('Row 10, field 5');
  await expect(grid).toBeFocused();
  await expect(page.getByLabel('Recorded selection')).toHaveText('[]');
});
