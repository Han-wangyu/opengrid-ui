import { expect, test } from '@playwright/test';
import {
  activeDescendantId, activeOptionTrace, cellText, comboTrace,
  containerTrace, editorCount, events,
  inputSelection, listScrollTop, openPage, optionTraces, resetEvents,
  setListScrollTop, startEdit, visibleStatuses,
  type RichEvent,
} from './rich-driver';
import { asyncCalls } from './rich-instrumentation';
import { eachSide } from './rich-sides';

test.describe('M7 rich-select round-1 review differential regressions', () => {
  test('typing fuzzy: "Zebra" ranks Pear across the full unfiltered list', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 0, 'fruit');
      await page.keyboard.type('Zebra');
      await page.waitForTimeout(120);

      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Pear', posinset: 18 });
      expect((await optionTraces(page, side))[0]?.setsize).toBe(20);

      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      const fired = await events(page);
      expect(fired.map(event => event.type)).toEqual([
        'cellEditingStarted', 'cellValueChanged', 'cellEditingStopped',
      ]);
      expect(fired[1]).toMatchObject({ columnId: 'fruit', oldValue: 'Banana', newValue: 'Pear' });
      expect(await cellText(page, side, 0, 'fruit')).toBe('Pear');
    });
  });

  test('typing fuzzy: a non-matching query clears the highlight and Enter reverts to the opened value', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 0, 'fruit');
      await page.keyboard.type('qqqqq');
      await page.waitForTimeout(120);

      expect(await activeOptionTrace(page, side)).toBeNull();
      expect(await activeDescendantId(page, side)).toBeNull();
      expect((await inputSelection(page, side)).value).toBe('qqqqq');

      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      const fired = await events(page);
      expect(fired.map(event => event.type)).toEqual(['cellEditingStarted', 'cellEditingStopped']);
      expect(fired[1]).toMatchObject({ columnId: 'fruit', value: 'Banana', valueChanged: false });
      expect(await cellText(page, side, 0, 'fruit')).toBe('Banana');
    });
  });

  test('typing fuzzy: Backspace reruns the full-string ranking instead of keeping the stale highlight', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'fruit');
      await page.keyboard.type('bl');
      await page.waitForTimeout(100);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Blackberry' });

      await page.keyboard.press('Backspace');
      await page.waitForTimeout(100);
      expect((await inputSelection(page, side)).value).toBe('b');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Banana', posinset: 4 });
    });
  });

  test('typing: Home and End move the caret without moving the list highlight', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'fruit');
      const opened = await activeOptionTrace(page, side);
      expect(opened).toMatchObject({ text: 'Banana' });

      await page.keyboard.press('Home');
      await page.waitForTimeout(50);
      expect((await inputSelection(page, side)).start).toBe(0);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Banana' });

      await page.keyboard.press('End');
      await page.waitForTimeout(50);
      const afterEnd = await inputSelection(page, side);
      expect(afterEnd.start).toBe(afterEnd.value.length);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Banana' });
    });
  });

  test('plain select: collapsed ArrowDown/ArrowUp only expand and keep the highlight on Red', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'color');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(80);
      expect((await comboTrace(page, side)).expanded).toBe('true');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Red', posinset: 1 });

      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      expect((await comboTrace(page, side)).expanded).toBe('false');
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(80);
      expect((await comboTrace(page, side)).expanded).toBe('true');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Red', posinset: 1 });
    });
  });

  test('plain select: a collapsed printable key expands and runs the type-ahead pick', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'color');
      await page.keyboard.type('a');
      await page.waitForTimeout(80);
      expect((await comboTrace(page, side)).expanded).toBe('true');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Amber', posinset: 4 });
    });
  });

  test('same-tick retarget does not commit the previous picker candidate onto the new cell', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 0, 'country');
      await page.evaluate(() => {
        window.__api?.startEditingCell({ rowIndex: 0, colKey: 'fruit' });
        window.__api?.stopEditing(false);
      });
      await page.waitForTimeout(150);

      expect(await editorCount(page, side)).toBe(0);
      expect(await cellText(page, side, 0, 'fruit')).toBe('Banana');
      const fired = await events(page);
      expect(fired.map(event => `${event.columnId}:${event.type}`)).toEqual([
        'country:cellEditingStarted',
        'country:cellEditingStopped',
        'fruit:cellEditingStarted',
        'fruit:cellEditingStopped',
      ]);
      expect(fired.every(event => event.type !== 'cellValueChanged')).toBe(true);
      const stops = fired.filter((event): event is RichEvent => event.type === 'cellEditingStopped');
      expect(stops.map(event => [event.columnId, event.valueChanged])).toEqual([
        ['country', false],
        ['fruit', false],
      ]);
    });
  });

  test('async: a mid-debounce keystroke immediately empties the stale list and whitespace still dispatches', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'asyncCountry');
      await page.keyboard.type('ger');
      await page.waitForTimeout(450);
      expect((await containerTrace(page, side)).role).toBe('listbox');

      await page.keyboard.type('x');
      await page.waitForTimeout(120);
      const mid = await containerTrace(page, side);
      expect(mid.role).toBe('presentation');
      expect(mid.optionCount).toBe(0);

      await page.waitForTimeout(350);
      // 'gerx' matches no country: the resolved empty phase keeps the
      // presentation container and surfaces the No matches status.
      expect((await containerTrace(page, side)).role).toBe('presentation');
      expect(await visibleStatuses(page, side)).toContain('No matches');

      for (let i = 0; i < 4; i += 1) await page.keyboard.press('Backspace');
      await page.waitForTimeout(350);
      const callsBeforeSpace = (await asyncCalls(page)).length;
      await page.keyboard.type('   ');
      await page.waitForTimeout(450);
      expect((await asyncCalls(page)).length).toBe(callsBeforeSpace + 1);
      expect((await containerTrace(page, side)).role).toBe('listbox');
    });
  });

  test('async: a resolved list containing the opened value re-seeds highlight and scroll on it', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'asyncCountry');
      await page.keyboard.type('ger');
      await page.waitForTimeout(450);
      for (let i = 0; i < 3; i += 1) await page.keyboard.press('Backspace');
      await page.waitForTimeout(350);
      // The fixture trims whitespace to an empty query, so this resolves the
      // full 42-country list which contains the opened value Germany.
      await page.keyboard.type('   ');
      await page.waitForTimeout(450);
      expect((await containerTrace(page, side)).role).toBe('listbox');

      const active = await activeOptionTrace(page, side);
      expect(active).toMatchObject({ text: 'Germany', posinset: 20, setsize: 42, active: true });
      expect((await optionTraces(page, side)).every(option => option.setsize === 42)).toBe(true);
      // Minimum-scroll: row 19 bottom (600px) minus the 180px viewport.
      expect(await listScrollTop(page, side)).toBe(420);
    });
  });

  test('async: IME composition dispatches only after the commit, then highlights Italy', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'asyncCountry');
      const cdp = await page.context().newCDPSession(page);
      await page.keyboard.press('Backspace');
      await page.waitForTimeout(60);
      const callsBefore = (await asyncCalls(page)).length;

      await cdp.send('Input.imeSetComposition', { text: 'it', selectionStart: 2, selectionEnd: 2 });
      await page.waitForTimeout(120);
      expect((await asyncCalls(page)).length).toBe(callsBefore);
      expect((await inputSelection(page, side)).value).toBe('it');

      await cdp.send('Input.insertText', { text: 'ita' });
      await page.waitForTimeout(500);
      expect((await asyncCalls(page)).length).toBe(callsBefore + 1);
      expect((await containerTrace(page, side)).role).toBe('listbox');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Italy' });
      await cdp.detach();
    });
  });

  test('virtual list: scrolling the highlight out of view clears the active reference and Enter still commits it', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 0, 'country');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Germany', posinset: 20 });
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(60);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Ghana', posinset: 21 });

      await setListScrollTop(page, side, 0);
      await page.waitForTimeout(100);
      expect(await listScrollTop(page, side)).toBe(0);

      // Both grids clear aria-activedescendant while the highlighted row has
      // no visible pixels; the internal highlight survives the scroll.
      expect(await activeDescendantId(page, side)).toBeNull();
      expect(await activeOptionTrace(page, side)).toBeNull();

      // Scrolling the row back into view restores the announcement without a keystroke.
      // Country rows are 32px tall; Ghana (index 20) starts at 640, so 512 reveals it.
      await setListScrollTop(page, side, 512);
      await page.waitForTimeout(100);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Ghana', posinset: 21, active: true });

      // Enter commits Ghana, not the opened value Germany.
      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      expect(await editorCount(page, side)).toBe(0);
      const fired = await events(page);
      expect(fired.map(event => event.type)).toEqual([
        'cellEditingStarted', 'cellValueChanged', 'cellEditingStopped',
      ]);
      expect(fired[1]).toMatchObject({ columnId: 'country', oldValue: 'Germany', newValue: 'Ghana' });
    });
  });

  test('rich picker: Escape collapses and a second Enter commits the original value without a change event', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 0, 'country');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(60);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      expect((await comboTrace(page, side)).expanded).toBe('false');

      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      expect(await editorCount(page, side)).toBe(0);
      const fired = await events(page);
      expect(fired.map(event => event.type)).toEqual(['cellEditingStarted', 'cellEditingStopped']);
      expect(fired[1]).toMatchObject({ columnId: 'country', value: 'Germany', valueChanged: false });
    });
  });

  test('rich picker: collapsed ArrowUp and printable keys stay collapsed while ArrowDown reopens on the current value', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'country');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);

      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(60);
      expect((await comboTrace(page, side)).expanded).toBe('false');
      await page.keyboard.press('c');
      await page.waitForTimeout(60);
      expect((await comboTrace(page, side)).expanded).toBe('false');
      await page.keyboard.press('PageDown');
      await page.waitForTimeout(60);
      expect((await comboTrace(page, side)).expanded).toBe('false');

      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(80);
      expect((await comboTrace(page, side)).expanded).toBe('true');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Germany', posinset: 20 });
    });
  });

  test('typing picker: a hidden fuzzy search is discarded when ArrowDown reopens on the current value', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 1, 'fruit');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Apple' });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);

      await page.keyboard.type('c');
      await page.waitForTimeout(60);
      expect((await comboTrace(page, side)).expanded).toBe('false');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(80);
      expect((await comboTrace(page, side)).expanded).toBe('true');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Apple', posinset: 1 });
    });
  });
});
