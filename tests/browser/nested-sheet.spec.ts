import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

function clipboard(element: Locator, type: 'copy' | 'paste', value = '') {
  return element.evaluate((target, { type, value }) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    const event = new ClipboardEvent(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    return target.dispatchEvent(event);
  }, { type, value });
}

async function openSheets(page: Page) {
  await page.goto('/react17-arco262-ts4/dist/?nested-sheet');
  const master = page.getByRole('grid', { name: 'Master sheet', exact: true });
  const detail = master.getByRole('grid', { name: 'Detail sheet', exact: true });
  return { master, detail, anchor: master.getByRole('gridcell', { name: /^14\b/ }) };
}

function masterCell(master: Locator, rowIndex: number, column: 'name' | 'score' = 'score') {
  return master.locator(`:scope > .og-scroll > .og-canvas > .og-body > [data-og-row-index="${rowIndex}"] [data-og-col-id=${column}]`);
}

test('@m3 keeps keyboard edits and undo within the focused detail sheet', async ({ page }) => {
  const { master, detail, anchor } = await openSheets(page);
  await anchor.click();
  await clipboard(master, 'paste', '19');
  const editedMaster = master.getByRole('gridcell', { name: /^19\b/ });
  await expect(editedMaster).toHaveAttribute('aria-selected', 'true');
  await detail.getByRole('gridcell', { name: '101', exact: true }).click();
  await page.keyboard.press('ArrowDown');
  const selectedDetail = detail.getByRole('gridcell', { name: /^102\b/ });
  await expect(selectedDetail).toHaveAttribute('aria-selected', 'true');
  await expect(editedMaster).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('F2');
  const editor = detail.getByRole('textbox', { name: 'Detail editor' });
  await expect(editor).toBeFocused();
  await expect(master.getByRole('textbox', { name: 'Master editor' })).toHaveCount(0);
  await editor.fill('202');
  await editor.press('Enter');
  await expect(detail.getByRole('gridcell', { name: /^202\b/ })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(selectedDetail).toBeVisible();
  await expect(editedMaster).toBeVisible();
});

test('@m3 copies and pastes only the focused detail sheet and preserves input clipboard events', async ({ page }) => {
  await page.addInitScript(() => {
    const writes: string[] = [];
    Object.defineProperty(window, 'nestedSheetCopies', { value: writes });
    Object.defineProperty(navigator, 'clipboard', { value: { async writeText(value: string) { writes.push(value); } } });
  });
  const { master, detail, anchor } = await openSheets(page);
  await anchor.click();
  await detail.getByRole('gridcell', { name: '101', exact: true }).click();
  await clipboard(detail, 'copy');
  await clipboard(detail, 'paste', '201');
  await expect(detail.getByRole('gridcell', { name: /^201\b/ })).toBeVisible();
  await expect(anchor).toBeVisible();
  const note = master.getByRole('textbox', { name: 'Account note' });
  await note.dblclick();
  await expect(note).toBeFocused();
  await note.click({ button: 'right' });
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await clipboard(note, 'copy')).toBe(true);
  expect(await clipboard(note, 'paste', 'text for the input')).toBe(true);
  expect(await page.evaluate(() => Reflect.get(window, 'nestedSheetCopies'))).toEqual(['101']);
});

test('@m3 ignores cells in a detail sheet during a drag in the master sheet', async ({ page }) => {
  const { master, detail, anchor } = await openSheets(page);
  const from = await anchor.boundingBox();
  const to = await detail.getByRole('gridcell', { name: '103', exact: true }).boundingBox();
  if (!from || !to) throw new Error('Expected visible cells in both sheets');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2);
  await page.mouse.up();
  await expect(anchor).toHaveAttribute('aria-selected', 'true');
  await expect(master.getByRole('gridcell', { name: /^28\b/ })).toHaveAttribute('aria-selected', 'false');
});

test('@m3 moves the master active cell across an expanded detail with arrows and Tab', async ({ page }) => {
  const { master, anchor, detail } = await openSheets(page);
  const grace = masterCell(master, 2);
  await anchor.click();
  await page.keyboard.press('ArrowDown');
  await expect(master).toHaveAttribute('aria-activedescendant', (await grace.getAttribute('id'))!);
  await page.keyboard.press('ArrowUp');
  await expect(master).toHaveAttribute('aria-activedescendant', (await anchor.getAttribute('id'))!);

  await page.keyboard.press('Tab');
  const graceName = masterCell(master, 2, 'name');
  await expect(graceName).toContainText('Grace');
  await expect(master).toHaveAttribute('aria-activedescendant', (await graceName.getAttribute('id'))!);
  await page.keyboard.press('Shift+Tab');
  await expect(master).toHaveAttribute('aria-activedescendant', (await anchor.getAttribute('id'))!);
  await expect(master).toBeFocused();
  await expect(detail.locator('[aria-selected=true]')).toHaveCount(0);
});

test('@m3 copies and summarizes only the master data rows in a range across an expanded detail', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      async writeText(value: string) { Reflect.set(window, 'masterSheetCopy', value); },
    } });
  });
  const { master, anchor } = await openSheets(page);
  await anchor.click();
  await masterCell(master, 2).click({ modifiers: ['Shift'] });
  await clipboard(master, 'copy');
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'masterSheetCopy'))).toBe('14\r\n28');
  const summary = page.getByRole('status').filter({ hasText: 'Sum 42' });
  await expect(summary).toContainText('Count 2');
});

test('@m3 pastes and fills consecutive master rows across a detail with undo and redo', async ({ page }) => {
  const { master, anchor, detail } = await openSheets(page);
  const grace = masterCell(master, 2);
  const katherine = masterCell(master, 3);
  const barbara = masterCell(master, 4);
  await anchor.click();
  await clipboard(master, 'paste', '17\n42\n59');
  await expect(grace).toHaveText('42');
  await expect(katherine).toHaveText('59');
  await page.keyboard.press('Control+z');
  await expect(grace).toHaveText('28');
  await page.keyboard.press('Control+y');
  await expect(grace).toHaveText('42');

  await grace.click({ modifiers: ['Shift'] });
  await grace.getByRole('button', { name: 'Fill selection' }).dragTo(barbara);
  await expect(katherine).toHaveText('17');
  await expect(barbara).toHaveText('42');
  await expect(detail.getByRole('gridcell', { name: '101', exact: true })).toBeVisible();
});
