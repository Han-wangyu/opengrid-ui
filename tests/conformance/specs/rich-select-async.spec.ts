import { expect, test, type Page } from '@playwright/test';
import {
  activeOptionTrace, cellText, comboTrace, containerTrace, events,
  inputSelection, openPage, optionTraces, resetEvents, startEdit, visibleStatuses,
  type RichEvent, type SideName,
} from './rich-driver';
import { asyncCalls } from './rich-instrumentation';

const SIDES: SideName[] = ['ref', 'og'];

async function eachSide(page: Page, fn: (page: Page, side: SideName) => Promise<void>): Promise<void> {
  for (const side of SIDES) {
    await test.step(side, async () => {
      await fn(page, side);
    });
  }
}

async function waitForCallCount(page: Page, count: number): Promise<void> {
  await page.waitForFunction(
    expected => (window as unknown as { __asyncCalls?: unknown[] }).__asyncCalls?.length === expected,
    count,
    { timeout: 2000 },
  );
}

test.describe('M7 rich-select-editor async (filterListAsync) conformance', () => {
  test('opens idle with a presentation container, hidden status, zero calls and a selected prefilled input', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'asyncCountry');

      expect(await asyncCalls(page)).toHaveLength(0);
      const container = await containerTrace(page, side);
      expect(container.role).toBe('presentation');
      expect(container.optionCount).toBe(0);
      expect(await visibleStatuses(page, side)).toEqual([]);

      const combo = await comboTrace(page, side);
      expect(combo).toMatchObject({ label: 'Async', tag: 'input', expanded: 'true' });
      expect(combo.controls).toBeTruthy();
      expect(combo.active).toBeNull();

      const input = await inputSelection(page, side);
      expect(input).toMatchObject({
        value: 'Germany', placeholder: 'Type to search...', start: 0, end: 7,
      });
    });
  });

  test('stays hidden through the debounce, shows Loading then No matches, and clears without a new call', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'asyncCountry');

      await page.keyboard.type('zzzz');
      await page.waitForTimeout(150);
      expect(await asyncCalls(page)).toHaveLength(0);
      expect(await visibleStatuses(page, side)).toEqual([]);

      const seen: string[] = [];
      const deadline = Date.now() + 1500;
      while (Date.now() < deadline) {
        const statuses = await visibleStatuses(page, side);
        for (const status of statuses) {
          if (!seen.includes(status)) seen.push(status);
        }
        if (seen.includes('No matches')) break;
        await page.waitForTimeout(10);
      }
      expect(seen).toEqual(['Loading...', 'No matches']);
      expect(await asyncCalls(page)).toHaveLength(1);
      expect((await containerTrace(page, side)).role).toBe('presentation');
      expect((await comboTrace(page, side)).active).toBeNull();

      for (let i = 0; i < 4; i += 1) await page.keyboard.press('Backspace');
      await page.waitForTimeout(350);
      expect(await asyncCalls(page)).toHaveLength(1);
      expect(await visibleStatuses(page, side)).toEqual([]);
      expect((await containerTrace(page, side)).role).toBe('presentation');
    });
  });

  test('resolved rows flip the container to listbox and picking Italy commits the full event triple', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 0, 'asyncCountry');

      await page.keyboard.type('ger');
      await waitForCallCount(page, 1);
      await page.waitForTimeout(80);
      expect(await visibleStatuses(page, side)).toEqual([]);
      expect((await containerTrace(page, side)).role).toBe('listbox');
      let options = await optionTraces(page, side);
      expect(options).toHaveLength(1);
      expect(options[0]).toMatchObject({ text: 'Germany', posinset: 1, setsize: 1 });
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Germany' });

      for (let i = 0; i < 3; i += 1) await page.keyboard.press('Backspace');
      await page.waitForTimeout(350);
      expect(await asyncCalls(page)).toHaveLength(1);

      await page.keyboard.type('ita');
      await waitForCallCount(page, 2);
      await page.waitForTimeout(80);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Italy', posinset: 1 });

      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      const expected: RichEvent[] = [
        { type: 'cellEditingStarted', rowIndex: 0, columnId: 'asyncCountry', value: 'Germany' },
        { type: 'cellValueChanged', rowIndex: 0, columnId: 'asyncCountry', value: 'Italy', oldValue: 'Germany', newValue: 'Italy' },
        { type: 'cellEditingStopped', rowIndex: 0, columnId: 'asyncCountry', value: 'Italy', oldValue: 'Germany', newValue: 'Italy', valueChanged: true },
      ];
      expect(await events(page)).toEqual(expected);
      expect(await cellText(page, side, 0, 'asyncCountry')).toBe('Italy');

      // The scalar search contract matches; the framework-bean key set is an
      // accepted dialect divergence (full v37 bean vs { data, search }).
      const calls = await asyncCalls(page);
      expect(calls.map(call => call.scalars.search)).toEqual(['ger', 'ita']);
      if (side === 'og') expect(calls.every(call => call.keys.join(',') === 'data,search')).toBe(true);
      else expect(calls.every(call => call.keys.length > 10 && call.keys.includes('search'))).toBe(true);
      options = await optionTraces(page, side);
      expect(options).toEqual([]);
    });
  });
});
