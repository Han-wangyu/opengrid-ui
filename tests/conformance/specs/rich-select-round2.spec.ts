import { expect, test } from '@playwright/test';
import {
  activeOptionTrace, cellText, clickOption, comboTrace, containerTrace, editorCount,
  events, openPage, optionTraces, resetEvents, scrollCellIntoView, startEdit, visibleStatuses,
} from './rich-driver';
import { asyncCalls, degradedCalls, rejectCalls } from './rich-instrumentation';
import { eachSide } from './rich-sides';

test.describe('M7 rich-select round-2 review differential regressions', () => {
  test('null option: keyboard navigation onto the null row commits an explicit null', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 0, 'tag');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Alpha', posinset: 1, setsize: 3 });
      expect((await optionTraces(page, side)).map(option => option.text)).toEqual(['Alpha', '', 'Beta']);

      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(60);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: '', posinset: 2 });

      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      expect(await editorCount(page, side)).toBe(0);
      const fired = await events(page);
      expect(fired.map(event => event.type)).toEqual([
        'cellEditingStarted', 'cellValueChanged', 'cellEditingStopped',
      ]);
      expect(fired[1]).toMatchObject({ columnId: 'tag', oldValue: 'Alpha', newValue: null });
      expect(await cellText(page, side, 0, 'tag')).toBe('');
    });
  });

  test('null option: a null cell reopens on its null row, and mouse pick still commits null', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 4, 'tag');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: '', posinset: 2 });
      // The picker opens with a visible list, so the first Escape only
      // collapses it; the second cancels editing.
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      await page.keyboard.press('Escape');
      await expect.poll(() => editorCount(page, side)).toBe(0);
      // v37 unmounts the editor before dispatching cellEditingStopped, so the
      // zero-count poll can still beat the late lifecycle event; drain it.
      await events(page);

      await resetEvents(page);
      await startEdit(page, side, 2, 'tag');
      await clickOption(page, side, 1);
      await page.waitForTimeout(120);
      expect(await editorCount(page, side)).toBe(0);
      const fired = await events(page);
      expect(fired.map(event => event.type)).toEqual([
        'cellEditingStarted', 'cellValueChanged', 'cellEditingStopped',
      ]);
      expect(fired[1]).toMatchObject({ columnId: 'tag', oldValue: 'Alpha', newValue: null });
    });
  });

  test('async: one Escape cancels while the popup is empty, but a ready list still collapses first', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);

      await startEdit(page, side, 0, 'asyncCountry');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      expect(await editorCount(page, side)).toBe(0);

      await startEdit(page, side, 0, 'asyncCountry');
      await page.keyboard.type('g');
      await page.waitForTimeout(120);
      expect((await containerTrace(page, side)).role).toBe('presentation');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      expect(await editorCount(page, side)).toBe(0);

      await startEdit(page, side, 0, 'asyncCountry');
      await page.keyboard.type('ger');
      await page.waitForTimeout(450);
      expect((await containerTrace(page, side)).role).toBe('listbox');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      expect(await editorCount(page, side)).toBe(1);
      expect((await comboTrace(page, side)).expanded).toBe('false');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      expect(await editorCount(page, side)).toBe(0);
    });
  });

  test('async: starting IME composition from a ready list clears it immediately without dispatching', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'asyncCountry');
      await page.keyboard.type('ger');
      await page.waitForTimeout(450);
      expect((await containerTrace(page, side)).role).toBe('listbox');
      const callsBefore = (await asyncCalls(page)).length;
      const cdp = await page.context().newCDPSession(page);

      // Composition starts at the end of the existing text, so the committed
      // search is the concatenated string; the exact keystroke sequence is
      // recorded by the async call log rather than assumed.
      await cdp.send('Input.imeSetComposition', { text: 'it', selectionStart: 2, selectionEnd: 2 });
      await page.waitForTimeout(100);
      const mid = await containerTrace(page, side);
      expect(mid.role).toBe('presentation');
      expect(mid.optionCount).toBe(0);
      expect((await asyncCalls(page)).length).toBe(callsBefore);

      await cdp.send('Input.insertText', { text: 'ita' });
      await page.waitForTimeout(500);
      const calls = await asyncCalls(page);
      expect(calls.length).toBe(callsBefore + 1);
      expect(calls[calls.length - 1]?.scalars.search).toBe('gerita');
      // No country contains 'gerita': the post-commit search resolves empty.
      expect((await containerTrace(page, side)).role).toBe('presentation');
      expect(await visibleStatuses(page, side)).toContain('No matches');
      await cdp.detach();
    });
  });

  test('Tab commits the highlighted pick without trapping focus, and a collapsed plain pick never changes value', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 0, 'country');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(60);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Ghana', posinset: 21 });

      await page.keyboard.press('Tab');
      await page.waitForTimeout(120);
      const fired = await events(page);
      const changed = fired.filter(event => event.type === 'cellValueChanged');
      expect(changed).toHaveLength(1);
      expect(changed[0]).toMatchObject({ columnId: 'country', oldValue: 'Germany', newValue: 'Ghana' });
      // The popup list must never receive Tab focus on either side.
      expect(await page.evaluate(() => !document.activeElement?.closest('[role="listbox"]'))).toBe(true);
      // Strategy split pending the M8 keyboard task: the reference grid also
      // opens the next cell editor, while OpenGrid ends the edit session.
      expect(await editorCount(page, side)).toBe(side === 'ref' ? 1 : 0);

      await resetEvents(page);
      await startEdit(page, side, 0, 'color');
      await page.keyboard.press('Tab');
      await page.waitForTimeout(120);
      const plain = await events(page);
      expect(plain.some(event => event.type === 'cellValueChanged')).toBe(false);
      expect(await page.evaluate(() => !document.activeElement?.closest('[role="listbox"]'))).toBe(true);
    });
  });

  test('async: a rejected search surfaces the No matches state on both grids', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await scrollCellIntoView(page, side, 0, 'rejectCountry');
      await startEdit(page, side, 0, 'rejectCountry');
      await page.keyboard.type('x');

      await expect.poll(() => rejectCalls(page), { timeout: 5000 }).toHaveLength(1);
      await expect.poll(async () => (await containerTrace(page, side)).role, { timeout: 5000 })
        .toBe('presentation');
      await expect.poll(() => visibleStatuses(page, side), { timeout: 5000 })
        .toContain('No matches');
    });
  });

  test('misconfigured async without typing degrades to a one-shot sync source with local type-ahead', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await scrollCellIntoView(page, side, 0, 'degradedTag');
      await startEdit(page, side, 0, 'degradedTag');
      await expect.poll(() => degradedCalls(page), { timeout: 5000 }).toHaveLength(1);
      await expect.poll(async () => (await containerTrace(page, side)).role, { timeout: 5000 })
        .toBe('listbox');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Alpha', posinset: 1, setsize: 3 });

      await page.keyboard.type('b');
      await page.waitForTimeout(100);
      expect((await degradedCalls(page)).length).toBe(1);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Beta', posinset: 3 });

      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      expect(await editorCount(page, side)).toBe(0);
      const fired = await events(page);
      expect(fired[1]).toMatchObject({ columnId: 'degradedTag', oldValue: 'Alpha', newValue: 'Beta' });
    });
  });
});
