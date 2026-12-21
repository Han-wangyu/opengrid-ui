import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface RowState {
  checked: string | null;
  disabled: boolean;
  expanded: string | null;
}
interface VisibleEvent { visible?: boolean; cols: string[] }
interface Api {
  setGridOption(key: string, value: unknown): void;
  getColumnState(): Array<{ colId: string; hide?: boolean }>;
  showColumnChooser(params?: unknown): void;
  setColumnsVisible(keys: string[], visible: boolean): void;
  addEventListener(type: string, listener: (event: {
    visible?: boolean;
    columns?: Array<{ getColId(): string }>;
  }) => void): void;
}
interface GridWindow extends Window {
  __api: Api;
  __visibleEvents: VisibleEvent[];
}

const a = { colId: 'a', headerName: 'ColA' };
const b = { colId: 'b', headerName: 'ColB' };
const abLayout = [{ headerName: 'G', children: [{ colId: 'a' }, { colId: 'b' }] }];

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.waitForFunction(() => Boolean((window as unknown as GridWindow).__api));
  await page.evaluate(options => {
    const win = window as unknown as GridWindow;
    win.__visibleEvents = [];
    win.__api.addEventListener('columnVisible', event => {
      win.__visibleEvents.push({
        visible: event.visible,
        cols: event.columns?.map(column => column.getColId()) ?? [],
      });
    });
    win.__api.setGridOption('columnDefs', options);
  }, defs);
  await page.waitForTimeout(150);
}

async function setDefs(page: Page, defs: Def[]): Promise<void> {
  await page.evaluate(options => {
    (window as unknown as GridWindow).__api.setGridOption('columnDefs', options);
  }, defs);
  await page.waitForTimeout(150);
}

async function openChooser(page: Page, columnLayout: unknown = abLayout): Promise<void> {
  await page.evaluate(layout => {
    (window as unknown as GridWindow).__api.showColumnChooser({ columnLayout: layout });
  }, columnLayout);
  await page.waitForTimeout(150);
}

async function clearEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as GridWindow).__visibleEvents = [];
  });
}

async function visibleEvents(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as GridWindow).__visibleEvents);
}

async function hiddenOf(page: Page, id: string): Promise<boolean> {
  return page.evaluate(colId => (window as unknown as GridWindow).__api.getColumnState()
    .find(item => item.colId === colId)?.hide === true, id);
}

async function rows(page: Page): Promise<RowState[]> {
  return page.evaluate(() => Array.from(
    document.querySelectorAll('[role="dialog"] [role="treeitem"]'),
  ).map(el => {
    const input = el.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    return {
      checked: el.getAttribute('aria-checked'),
      disabled: input?.disabled ?? false,
      expanded: el.getAttribute('aria-expanded'),
    };
  }));
}

async function clickRow(page: Page, index: number): Promise<void> {
  await page.locator('[role="dialog"] [role="treeitem"]').nth(index)
    .locator('input[type="checkbox"]').click({ force: true });
  await page.waitForTimeout(150);
}

async function search(page: Page, value: string): Promise<void> {
  await page.locator('[role="dialog"] input[aria-label="Search columns"], '
    + '[role="dialog"] input[aria-label="Filter Columns Input"]').first().fill(value);
  await page.waitForTimeout(750);
}

test('M7 round-43 searched empty actionable snapshot keeps hidden and visible directions', async ({ page }) => {
  test.setTimeout(60000);
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const hidden of [true, false]) {
      await test.step(`${side}: initial hidden=${hidden}`, async () => {
        await load(page, side, [
          { ...a, headerName: 'Alpha', hide: hidden, lockVisible: true },
          b,
        ]);
        await openChooser(page);
        await setDefs(page, [{ ...a, headerName: 'Alpha', hide: hidden }, b]);
        await search(page, 'Alpha');
        expect((await rows(page))[1]?.disabled).toBe(false);
        expect((await rows(page))[0]?.checked).toBe(String(!hidden));
        await clearEvents(page);

        await clickRow(page, 0);

        expect(await hiddenOf(page, 'a')).toBe(!hidden);
        expect(await visibleEvents(page)).toEqual([{ visible: hidden, cols: ['a'] }]);
        expect((await rows(page))[0]?.checked).toBe(String(hidden));
      });
    }
  }
});

test('M7 round-43 detached readd keeps captured locks through repeated group clicks', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ ...a, hide: true }, b]);
    await openChooser(page);
    await setDefs(page, [b]);
    await setDefs(page, [{ ...a, hide: true, lockVisible: true }, b]);
    await page.evaluate(() => {
      const api = (window as unknown as GridWindow).__api;
      api.setColumnsVisible(['b'], false);
      api.setColumnsVisible(['b'], true);
    });
    await page.waitForTimeout(150);
    await clearEvents(page);

    await clickRow(page, 0);
    expect(await visibleEvents(page)).toEqual([{ visible: true, cols: ['a'] }]);
    expect((await rows(page))[0]).toMatchObject({ checked: 'true', disabled: false });
    expect((await rows(page))[1]?.checked).toBe('false');

    await clearEvents(page);
    await clickRow(page, 0);
    expect(await visibleEvents(page)).toEqual([{ visible: false, cols: ['b'] }]);
    expect(await hiddenOf(page, 'b')).toBe(true);
    expect((await rows(page))[0]?.checked).toBe('false');

    await clearEvents(page);
    await clickRow(page, 0);
    expect(await visibleEvents(page)).toEqual([{ visible: true, cols: ['b'] }]);
    expect((await rows(page))[0]).toMatchObject({ checked: 'mixed' });
  }
});

test('M7 round-43 duplicate group colIds keep independent toggles and expansion', async ({ page }) => {
  const layout = [
    { colId: 'dupG', headerName: 'G1', children: [{ colId: 'a' }] },
    { colId: 'dupG', headerName: 'G2', children: [{ colId: 'b' }] },
  ];
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [a, b]);
    await openChooser(page, layout);
    await clearEvents(page);

    await clickRow(page, 2);
    expect(await visibleEvents(page)).toEqual([{ visible: false, cols: ['b'] }]);
    expect(await hiddenOf(page, 'b')).toBe(true);
    expect(await hiddenOf(page, 'a')).toBe(false);

    await page.locator('[role="dialog"] [role="treeitem"]').nth(2).focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(150);
    const current = await rows(page);
    expect(current).toHaveLength(3);
    expect(current[0]?.expanded).toBe('true');
    expect(current[2]?.expanded).toBe('false');
  }
});

test('M7 round-43 search permanently refreshes remounted leaf and group locks', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ ...a, headerName: 'Alpha', hide: true, lockVisible: true }, b]);
    await openChooser(page);
    await setDefs(page, [{ ...a, headerName: 'Alpha', hide: true }, b]);

    await search(page, 'Alpha');
    expect((await rows(page))[1]?.disabled).toBe(false);
    expect((await rows(page))[0]?.checked).toBe('false');

    await search(page, '');
    const current = await rows(page);
    expect(current[1]?.disabled).toBe(false);
    expect(current[0]?.checked).toBe('mixed');
  }
});
