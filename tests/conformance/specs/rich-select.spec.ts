import { expect, test, type Page } from '@playwright/test';
import {
  activeOptionTrace, cellText, clickCell, comboboxLocator, comboTrace, containerTrace,
  editorCount, events, optionClientHeights, optionTraces, resetEvents, startEdit,
  openPage, type RichEvent, type SideName,
} from './rich-driver';

const SIDES: SideName[] = ['ref', 'og'];

async function eachSide(page: Page, fn: (page: Page, side: SideName) => Promise<void>): Promise<void> {
  for (const side of SIDES) {
    await test.step(side, async () => {
      await fn(page, side);
    });
  }
}

test.describe('M7 rich-select-editor sync picker conformance', () => {
  test('opens expanded with the v37 combobox/listbox ARIA contract and seeds the current value', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'country');

      const combo = await comboTrace(page, side);
      expect(combo.expanded).toBe('true');
      expect(combo.label).toBe('Country');
      expect(combo.controls).toBeTruthy();
      expect(combo.active).toBeTruthy();
      expect(combo.tag).toBe('div');

      const container = await containerTrace(page, side);
      expect(container.role).toBe('listbox');

      const options = await optionTraces(page, side);
      expect(options.length).toBeGreaterThan(0);
      expect(options.every(option => option.setsize === 42)).toBe(true);
      const posinsets = options.map(option => option.posinset);
      expect(posinsets.every((value, index) => index === 0 || (value ?? 0) > (posinsets[index - 1] ?? 0))).toBe(true);

      const selected = options.filter(option => option.selected);
      expect(selected).toHaveLength(1);
      expect(selected[0]).toMatchObject({ text: 'Germany', posinset: 20 });
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Germany', active: true });
    });
  });

  test('type-ahead highlights Canada on "c" without filtering the 42-row list', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'country');
      await page.keyboard.type('c');
      await page.waitForTimeout(100);

      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Canada', posinset: 6 });
      const options = await optionTraces(page, side);
      expect(options[0]?.setsize).toBe(42);
    });
  });

  test('two-stage Escape first collapses the list then cancels editing with no value change', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 0, 'country');

      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      expect((await comboTrace(page, side)).expanded).toBe('false');
      expect((await containerTrace(page, side)).optionCount).toBe(0);
      expect(await events(page)).toEqual([
        { type: 'cellEditingStarted', rowIndex: 0, columnId: 'country', value: 'Germany' },
      ]);

      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      expect(await editorCount(page, side)).toBe(0);
      const expected: RichEvent[] = [
        { type: 'cellEditingStarted', rowIndex: 0, columnId: 'country', value: 'Germany' },
        { type: 'cellEditingStopped', rowIndex: 0, columnId: 'country', value: 'Germany', oldValue: 'Germany', valueChanged: false },
      ];
      expect(await events(page)).toEqual(expected);
    });
  });

  test('out-of-list cell seeds the first option and Enter commits it with the full event triple', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 3, 'country');

      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Argentina', posinset: 1, selected: false });

      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      expect(await editorCount(page, side)).toBe(0);
      const expected: RichEvent[] = [
        { type: 'cellEditingStarted', rowIndex: 3, columnId: 'country', value: 'Atlantis' },
        { type: 'cellValueChanged', rowIndex: 3, columnId: 'country', value: 'Argentina', oldValue: 'Atlantis', newValue: 'Argentina' },
        { type: 'cellEditingStopped', rowIndex: 3, columnId: 'country', value: 'Argentina', oldValue: 'Atlantis', newValue: 'Argentina', valueChanged: true },
      ];
      expect(await events(page)).toEqual(expected);
      expect(await cellText(page, side, 3, 'country')).toBe('Argentina');
    });
  });

  test('null cell seeds the first option and Enter commits it with oldValue null', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 4, 'country');

      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Argentina', posinset: 1 });

      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      const expected: RichEvent[] = [
        { type: 'cellEditingStarted', rowIndex: 4, columnId: 'country', value: null },
        { type: 'cellValueChanged', rowIndex: 4, columnId: 'country', value: 'Argentina', oldValue: null, newValue: 'Argentina' },
        { type: 'cellEditingStopped', rowIndex: 4, columnId: 'country', value: 'Argentina', oldValue: null, newValue: 'Argentina', valueChanged: true },
      ];
      expect(await events(page)).toEqual(expected);
      expect(await cellText(page, side, 4, 'country')).toBe('Argentina');
    });
  });

  test('moving the highlight then blurring another cell keeps the original value with no change event', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 1, 'country');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(60);
      expect((await activeOptionTrace(page, side))?.text).not.toBe('Brazil');

      await clickCell(page, side, 0, 'country');
      await page.waitForTimeout(120);
      const expected: RichEvent[] = [
        { type: 'cellEditingStarted', rowIndex: 1, columnId: 'country', value: 'Brazil' },
        { type: 'cellEditingStopped', rowIndex: 1, columnId: 'country', value: 'Brazil', oldValue: 'Brazil', newValue: 'Brazil', valueChanged: false },
      ];
      expect(await events(page)).toEqual(expected);
      expect(await cellText(page, side, 1, 'country')).toBe('Brazil');
    });
  });

  test('char-seeded open parks the highlight on the seed match (Japan for key "j")', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'country', 'j');
      await page.waitForTimeout(100);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Japan', posinset: 32 });
    });
  });

  test('plain select opens collapsed, then shows the 24px five-row non-virtualized list seeded on Red', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 0, 'color');

      const collapsed = await comboTrace(page, side);
      expect(collapsed.expanded).toBe('false');
      expect(collapsed.label).toBe('Color (plain)');
      expect((await containerTrace(page, side)).optionCount).toBe(0);

      await comboboxLocator(page, side).click();
      await page.waitForTimeout(100);

      const container = await containerTrace(page, side);
      expect(container.role).toBe('listbox');
      expect(container.optionCount).toBe(5);
      expect(container.clientHeight).toBe(120);
      expect(await optionClientHeights(page, side)).toEqual([24, 24, 24, 24, 24]);

      const options = await optionTraces(page, side);
      expect(options.map(option => option.text)).toEqual(['Red', 'Green', 'Blue', 'Amber', 'Violet']);
      expect(options.every(option => option.setsize === 5)).toBe(true);
      expect(options[0]).toMatchObject({ text: 'Red', posinset: 1, selected: true, active: true });
    });
  });
});
