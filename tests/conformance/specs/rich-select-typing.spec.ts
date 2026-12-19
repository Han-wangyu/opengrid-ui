import { expect, test, type Page } from '@playwright/test';
import {
  activeOptionTrace, cellText, comboTrace, containerTrace, editorCount, events,
  inputSelection, openPage, optionTraces, resetEvents, startEdit,
  type RichEvent, type SideName,
} from './rich-driver';
import { valuesCalls } from './rich-instrumentation';

const SIDES: SideName[] = ['ref', 'og'];

async function eachSide(page: Page, fn: (page: Page, side: SideName) => Promise<void>): Promise<void> {
  for (const side of SIDES) {
    await test.step(side, async () => {
      await fn(page, side);
    });
  }
}

test.describe('M7 rich-select-editor typing, numeric and callback conformance', () => {
  test('allowTyping opens with the value selected and type-ahead highlights without filtering', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 0, 'fruit');

      // v37.0.0 ignores the configured inputPlaceholder and always uses the
      // built-in "Select an option..." for synchronous typing pickers.
      const opened = await inputSelection(page, side);
      expect(opened).toMatchObject({ value: 'Banana', placeholder: 'Select an option...', start: 0, end: 6 });
      expect((await optionTraces(page, side)).every(option => option.setsize === 20)).toBe(true);

      await page.keyboard.type('ch');
      await page.waitForTimeout(150);
      expect((await inputSelection(page, side)).value).toBe('ch');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Cherry', posinset: 7 });
      expect((await optionTraces(page, side))[0]?.setsize).toBe(20);

      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      const fired = await events(page);
      expect(fired.map(event => event.type)).toEqual([
        'cellEditingStarted', 'cellValueChanged', 'cellEditingStopped',
      ]);
      expect(fired[1]).toMatchObject({ columnId: 'fruit', oldValue: 'Banana', newValue: 'Cherry' });
      expect(await cellText(page, side, 0, 'fruit')).toBe('Cherry');
    });
  });

  test('numeric option values keep the number type through highlight and commit', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 0, 'rating');

      const options = await optionTraces(page, side);
      expect(options.map(option => option.text)).toEqual(['1', '2', '3', '4', '5']);
      expect(options.every(option => option.setsize === 5)).toBe(true);
      expect(await activeOptionTrace(page, side)).toMatchObject({ posinset: 3, selected: true });

      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(60);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(60);
      expect(await activeOptionTrace(page, side)).toMatchObject({ posinset: 5 });

      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      const fired = await events(page);
      const changed = fired.find((event): event is RichEvent => event.type === 'cellValueChanged');
      expect(changed).toBeTruthy();
      expect(changed?.oldValue).toBe(3);
      expect(changed?.newValue).toBe(5);
      expect(typeof changed?.oldValue).toBe('number');
      expect(typeof changed?.newValue).toBe('number');
      expect(fired.at(-1)).toMatchObject({ type: 'cellEditingStopped', valueChanged: true });
    });
  });

  test('callback values fire once per open with the row carrier and reopen fires again', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'city');

      const first = await valuesCalls(page);
      expect(first).toHaveLength(1);
      expect(first[0]?.data).toBeTruthy();
      // Dialect difference, kept observable on purpose: v37 passes its full
      // params bean (no search key until a search happens); the compat seam
      // passes the reduced { data, search } contract with an empty search.
      if (side === 'og') expect(first[0]?.search).toBe('');
      else expect('search' in (first[0] ?? {})).toBe(false);

      const options = await optionTraces(page, side);
      expect(options.every(option => option.setsize === 8)).toBe(true);
      expect(options.slice(0, 3).map(option => option.text)).toEqual(['London', 'Paris', 'Rome']);

      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      expect(await editorCount(page, side)).toBe(0);

      await startEdit(page, side, 1, 'city');
      expect(await valuesCalls(page)).toHaveLength(2);
    });
  });

  test('collapsed plain picker exposes no listbox and the column header as its label', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 1, 'color');
      const combo = await comboTrace(page, side);
      expect(combo).toMatchObject({ expanded: 'false', label: 'Color (plain)', tag: 'div' });
      expect((await containerTrace(page, side)).optionCount).toBe(0);
    });
  });
});
