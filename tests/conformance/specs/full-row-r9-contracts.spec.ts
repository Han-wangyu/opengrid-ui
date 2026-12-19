import { expect, test, type Page } from '@playwright/test';
import {
  dblclickCell, editorCount, editorInCell, focusInfo, openGrid, resetEvents,
  rowData, snapshot, updateGridOptions,
  R0_NAME,
  type SideName,
} from './full-row-driver';

// Run the same gestures on both dialects; differential equality is the gate,
// with explicit anchors spelling out the contracted v37 behavior.
async function both(page: Page, run: (side: SideName) => Promise<Record<string, unknown>>) {
  const ref = await run('ref');
  const og = await run('og');
  expect(og).toEqual(ref);
  return og;
}

const FALSY_KINDS = ['null', 'emptyStr', 'false', 'zero', 'NaN'] as const;
const TRUTHY_KINDS = ['42', 'str', 'obj', 'arr'] as const;

// NaN cannot cross CDP serialization, so every probe value is built in-page.
const setGetRowIdRaw = (page: Page, kind: string) =>
  page.evaluate((k) => {
    const value = k === 'null' ? null
      : k === 'emptyStr' ? ''
      : k === 'false' ? false
      : k === 'zero' ? 0
      : k === 'NaN' ? Number.NaN
      : k === '42' ? 42
      : k === 'str' ? 'id'
      : k === 'obj' ? {}
      : k === 'arr' ? []
      : undefined;
    try {
      window.__api?.setGridOption('getRowId', value);
      return null;
    } catch (error) {
      // page.evaluate wraps with vendor-specific stacks; name+message first line is the contract.
      return `${(error as Error).name}: ${(error as Error).message.split('\n')[0]}`;
    }
  }, kind);

const commitError = async (page: Page) => {
  try {
    await updateGridOptions(page, { rowData: (await rowData(page)).map((row) => ({ ...row })) });
    return null;
  } catch (error) {
    return `${(error as Error).name}: ${(error as Error).message.split('\n')[0]}`;
  }
};

test.describe('M7 round-9 contracts: getRowId falsy matrix, rebind equality, seam drafts, DIV routing', () => {
  test('F58: every falsy non-undefined getRowId fails with the not-a-function message while truthy values use the callback guard', async ({ page }) => {
    const run = async (side: SideName) => {
      const out: Record<string, string | null> = {};
      for (const kind of [...FALSY_KINDS, ...TRUTHY_KINDS, 'undefined']) {
        await openGrid(page, side);
        out[kind] = await setGetRowIdRaw(page, kind);
        out[`${kind}:commit`] = await commitError(page);
      }
      return out;
    };
    const og = await both(page, run);
    for (const kind of FALSY_KINDS) {
      expect(og[kind]).toBeNull();
      expect(og[`${kind}:commit`] as string).toMatch(/TypeError: getRowId is not a function$/);
    }
    for (const kind of TRUTHY_KINDS) {
      expect(og[`${kind}:commit`] as string).toMatch(/TypeError: callback is not a function$/);
    }
    expect(og['undefined:commit']).toBeNull();
  });

  test('F59: a swap landing the live value on the draft suppresses the self-equal cellValueChanged', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      await page.keyboard.type('MUTATED_NAME');
      await resetEvents(page);
      await page.evaluate(() => {
        const next = (window.__rows ?? []).map((row) => ({ ...row }));
        next[0] = { id: 'r1', name: 'MUTATED_NAME', city: 'London', score: 10 };
        (window as unknown as { __probeNext: typeof next }).__probeNext = next;
        window.__api?.setGridOption('rowData', next);
      });
      await resetEvents(page);
      await page.keyboard.press('Enter');
      const snap = await snapshot(page);
      const nameStop = snap.events.find(
        (event) => event.type === 'cellEditingStopped' && event.columnId === 'name',
      );
      const persistedName = await page.evaluate(
        () => (window as unknown as { __probeNext: { name: string }[] }).__probeNext[0]?.name,
      );
      return {
        types: snap.types,
        nameStop: nameStop ? {
          oldValue: nameStop.oldValue, newValue: nameStop.newValue,
          value: nameStop.value, valueChanged: nameStop.valueChanged,
        } : null,
        persistedName,
      };
    };
    const og = await both(page, run);
    expect(og.types).toEqual([
      'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
      'rowValueChanged', 'rowEditingStopped',
    ]);
    expect(og.nameStop).toEqual({
      oldValue: 'Ada', newValue: 'MUTATED_NAME', value: 'MUTATED_NAME', valueChanged: true,
    });
    expect(og.persistedName).toBe('MUTATED_NAME');
  });

  for (const [label, colId, baseline] of [
    ['text', 'city', 'London'],
    ['number', 'score', 10],
  ] as const) {
    test(`F60: a seam-canceled emptied ${label} box reports its baseline value instead of null`, async ({ page }) => {
      const run = async (side: SideName) => {
        await openGrid(page, side);
        await dblclickCell(page, side, { rowIndex: 0, colId });
        await page.keyboard.press('Backspace'); // dblclick opens with the whole text selected
        expect(await editorInCell(page, side, { rowIndex: 0, colId }).inputValue()).toBe('');
        await resetEvents(page);
        const copy = await rowData(page);
        copy[0] = { ...copy[0], id: 'replaced-r1-f60' };
        await updateGridOptions(page, { rowData: copy });
        const snap = await snapshot(page);
        const stop = snap.events.find(
          (event) => event.type === 'cellEditingStopped' && event.columnId === colId,
        );
        return { types: snap.types, value: stop?.value, oldValue: stop?.oldValue };
      };
      const og = await both(page, run);
      expect(og.types).toEqual([
        'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
        'rowEditingStopped',
      ]);
      expect(og.value).toEqual(baseline);
      expect(og.oldValue).toEqual(baseline);
    });
  }

  test('F61: Shift+Tab routes focus to the active row id DIV and ArrowRight re-enters the name editor', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      await page.keyboard.press('Shift+Tab');
      const onId = { editors: await editorCount(page, side), focus: await focusInfo(page) };
      await resetEvents(page);
      await page.keyboard.press('ArrowRight');
      return {
        onId,
        after: {
          editors: await editorCount(page, side),
          focus: await focusInfo(page),
          types: (await snapshot(page)).types,
        },
      };
    };
    const og = await both(page, run);
    expect(og.onId).toMatchObject({ editors: 4, focus: { tag: 'div', col: 'id', rowIndex: 0 } });
    expect(og.after).toMatchObject({
      editors: 4,
      focus: { tag: 'input', col: 'name', rowIndex: 0 },
      types: [],
    });
  });

  test('F62: Tab crossing lands on the next row id DIV and ArrowRight keeps the session and enters its name editor', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      for (let i = 0; i < 4; i += 1) await page.keyboard.press('Tab');
      const onId = { editors: await editorCount(page, side), focus: await focusInfo(page) };
      // The crossing flushes its stop/start lifecycle on a later task; drain it before the reset.
      await snapshot(page);
      await resetEvents(page);
      await page.keyboard.press('ArrowRight');
      return {
        onId,
        after: {
          editors: await editorCount(page, side),
          focus: await focusInfo(page),
          types: (await snapshot(page)).types,
        },
      };
    };
    const og = await both(page, run);
    expect(og.onId).toMatchObject({ editors: 4, focus: { tag: 'div', col: 'id', rowIndex: 1 } });
    expect(og.after).toMatchObject({
      editors: 4,
      focus: { tag: 'input', col: 'name', rowIndex: 1 },
      types: [],
    });
  });

  test('F63: a seam cancel parks roving focus on the last editor cell and ArrowDown roams to the next row', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      const copy = await rowData(page);
      copy[0] = { ...copy[0], id: 'replaced-r1-f63' };
      await updateGridOptions(page, { rowData: copy });
      await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(0);
      const parked = await focusInfo(page);
      await page.keyboard.press('ArrowDown');
      return { parked, next: await focusInfo(page) };
    };
    const og = await both(page, run);
    expect(og.parked).toMatchObject({ tag: 'div', col: 'name', rowIndex: 0, rowPinned: null });
    expect(og.next).toMatchObject({ tag: 'div', col: 'name', rowIndex: 1, rowPinned: null });
  });
});
